import { filtersToRows, rowsToFilters } from './label-filter';

const row = (name: string, value: string) => ({ name, value });

test('rows and filters convert both ways', () => {
  expect(filtersToRows(undefined)).toEqual([]);
  expect(filtersToRows({ cluster: 'prod' })).toEqual([row('cluster', 'prod')]);
  expect(rowsToFilters([row(' cluster ', ' prod/eu 1 '), row('', ' ')])).toEqual({ filters: { cluster: 'prod/eu 1' } });
});

test.each([
  ['no name', [row('', 'prod')], /enter a label name/i],
  ['no value', [row('cluster', ' ')], /enter a value/i],
  ['a dash', [row('my-cluster', 'x')], /letters, digits and underscores/i],
  ['a leading digit', [row('1a', 'x')], /letters, digits and underscores/i],
  ['the same name twice', [row('cluster', 'a'), row('cluster', 'b')], /listed twice/i],
])('%s is refused', (_, rows, message) => {
  expect(rowsToFilters(rows).error).toMatch(message);
});

test('names of built-in object properties are ordinary labels', () => {
  expect(rowsToFilters([row('constructor', 'x')]).error).toBeUndefined();
});
