import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

// Unmount rendered components between tests so queries only see the current one.
afterEach(() => cleanup());
