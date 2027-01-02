import { render, waitFor } from '@testing-library/react';
import { ApiReferenceReact } from '@scalar/api-reference-react';
import apiClient from '@/lib/api/client';
import ApiDocsPage from './page';

jest.mock('@scalar/api-reference-react', () => ({ ApiReferenceReact: jest.fn(() => null) }));
jest.mock('@/lib/api/client', () => ({ __esModule: true, default: { get: jest.fn() } }));

it("turns off Scalar's developer tools and agent", async () => {
  (apiClient.get as jest.Mock).mockResolvedValue({ data: 'openapi: 3.0.0' });

  render(<ApiDocsPage />);
  await waitFor(() => expect(ApiReferenceReact).toHaveBeenCalled());

  const [{ configuration }] = (ApiReferenceReact as jest.Mock).mock.calls.at(-1);
  expect(configuration).toMatchObject({
    content: 'openapi: 3.0.0',
    showDeveloperTools: 'never',
    agent: { disabled: true },
  });
});
