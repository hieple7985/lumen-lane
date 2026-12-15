// Ambient module declarations. This file must stay a script (no imports or
// exports) so that `declare module` is ambient and visible to every project.

// Vite serves stylesheets as side-effect imports with no exported value.
// Only a wildcard is allowed here: an ambient declaration cannot name a
// relative module such as './index.css'.
declare module '*.css' {
  export {};
}

declare module '*.png' {
  const content: string;
  export default content;
}

declare module '*.jpg' {
  const content: string;
  export default content;
}
