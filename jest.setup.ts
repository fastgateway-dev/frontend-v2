import '@testing-library/jest-dom';
import { configure } from '@testing-library/dom';
import { getConfig } from '@testing-library/react';

// user-event has its own copy of @testing-library/dom, which knows nothing of
// React. Without this, every update it causes warns about a missing act().
const { asyncWrapper, eventWrapper, unstable_advanceTimersWrapper } = getConfig();
configure({ asyncWrapper, eventWrapper, unstable_advanceTimersWrapper });
