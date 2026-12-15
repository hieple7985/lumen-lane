// Global additions. This file is a module (it has an empty export) so that
// `declare global` augments the real global scope.

// Injected by Reddit into the web view; absent in the local preview.
declare global {
  interface Window {
    devvit?: object;
  }
}

export {};
