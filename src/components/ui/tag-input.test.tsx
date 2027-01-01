import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TagInput } from './tag-input';

// A tag can wrap to a new line or bring up a message, which moves what is
// below. A button that moves while it is pressed gets no click. jsdom has no
// layout, so these tests look at when the tag is added.

const onSave = jest.fn();
function Form({ start = [] as string[] }) {
  const [tags, setTags] = useState(start);
  const [isTicked, setIsTicked] = useState(false);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(tags);
      }}
    >
      <TagInput id="tags" label="Tags" value={tags} onChange={setTags} />
      <input type="checkbox" aria-label="Box" checked={isTicked} onChange={(e) => setIsTicked(e.target.checked)} />
      <button>Save</button>
      <p>Elsewhere</p>
    </form>
  );
}
const setup = (start?: string[]) => {
  render(<Form start={start} />);
  return userEvent.setup();
};
const tag = (name: string) => screen.queryByRole('button', { name: `Remove ${name}` });
const save = () => screen.getByRole('button', { name: 'Save' });

beforeEach(() => onSave.mockReset());

test('a typed tag is added only once the press on a button is over, and is part of the save', async () => {
  const user = setup(['a']);
  await user.type(screen.getByLabelText('Tags'), 'b');
  await user.pointer({ keys: '[MouseLeft>]', target: save() });
  expect(screen.getByLabelText('Tags')).not.toHaveFocus();
  expect(tag('b')).toBeNull();
  await user.pointer('[/MouseLeft]');
  expect(onSave.mock.calls).toEqual([[['a', 'b']]]);
  expect(tag('b')).toBeInTheDocument();
  expect(screen.getByLabelText('Tags')).toHaveValue('');
});

test('a press that is released elsewhere still adds the tag', async () => {
  const user = setup();
  await user.type(screen.getByLabelText('Tags'), 'b');
  fireEvent.mouseDown(save());
  act(() => screen.getByLabelText('Tags').blur());
  expect(tag('b')).toBeNull();
  fireEvent.mouseUp(document.body); // and no click
  expect(await screen.findByRole('button', { name: 'Remove b' })).toBeInTheDocument();
  expect(onSave).not.toHaveBeenCalled();
});

test.each(['{Enter}', ' '])('the keyboard: Tab, then %p on Save', async (key) => {
  const user = setup();
  await user.type(screen.getByLabelText('Tags'), 'b');
  await user.tab();
  expect(tag('b')).toBeInTheDocument();
  await user.tab();
  expect(save()).toHaveFocus();
  await user.keyboard(key);
  expect(onSave.mock.calls).toEqual([[['b']]]);
});

test('Tab adds the tag also after a press whose end was never seen', async () => {
  const user = setup();
  fireEvent.mouseDown(document.body); // a drag or a menu can swallow the mouseup
  act(() => screen.getByLabelText('Tags').focus());
  await user.keyboard('b');
  await user.tab();
  expect(tag('b')).toBeInTheDocument();
});

test('a release that was never seen does not turn later typing into a tag', async () => {
  const user = setup();
  const field = screen.getByLabelText('Tags');
  await user.click(field);
  fireEvent.mouseDown(document.body);
  act(() => field.blur());
  act(() => field.focus());
  await user.keyboard('b');
  fireEvent.mouseUp(document.body);
  expect(tag('b')).toBeNull();
  expect(field).toHaveValue('b');
});

// Some browsers leave the focus in the field when a button is tapped, and a
// screen reader clicks without a press.
test('a click that does not take the focus from the field', async () => {
  const user = setup();
  await user.type(screen.getByLabelText('Tags'), 'b');
  fireEvent.click(save());
  expect(onSave.mock.calls).toEqual([[['b']]]);
});

test.each(['mouse', 'bare click'])('a checkbox takes the click that ends the typing (%s)', async (by) => {
  const user = setup();
  await user.type(screen.getByLabelText('Tags'), 'b');
  const box = screen.getByLabelText('Box');
  if (by === 'mouse') await user.click(box);
  else fireEvent.click(box);
  expect(box).toBeChecked();
  expect(await screen.findByRole('button', { name: 'Remove b' })).toBeInTheDocument();
});

test('selecting the text with the mouse, released outside the field, leaves it there', async () => {
  const user = setup();
  const field = screen.getByLabelText('Tags');
  await user.type(field, 'b');
  fireEvent.mouseDown(field);
  fireEvent.mouseUp(field.parentElement!);
  fireEvent.click(field.parentElement!); // where browsers send the click
  expect(field).toHaveValue('b');
  expect(tag('b')).toBeNull();
});

test('removing another tag while one is typed removes only that one', async () => {
  const user = setup(['a', 'c']);
  await user.type(screen.getByLabelText('Tags'), 'b');
  await user.click(tag('a')!);
  await user.click(save());
  expect(onSave.mock.calls).toEqual([[['c', 'b']]]);
});

test('a click in the field itself leaves the text there', async () => {
  const user = setup();
  await user.type(screen.getByLabelText('Tags'), 'b');
  await user.click(screen.getByLabelText('Tags'));
  fireEvent.click(screen.getByLabelText('Tags')); // without a press, as a screen reader does
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 5)));
  expect(tag('b')).toBeNull();
  expect(screen.getByLabelText('Tags')).toHaveValue('b');
});
