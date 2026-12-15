/**
 * TypeScript 6 reports TS2882 for a side-effect import with no declaration,
 * so stylesheet imports need an ambient module. The bundler loads the file.
 */
declare module "*.css" {}
