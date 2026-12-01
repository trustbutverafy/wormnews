// Worm News in Sophia, as a Shrubbery shell extension (organism's scripts/vite-shell-extensions.ts reads this).
// It is compiled only into a build that names this directory in SHRUBBERY_EXTENSIONS. The route /wormnews talks to
// the local `wormnews` service gardend supervises (/services/wormnews) and to gardend itself, as the owner.
export default {
  entry: './src/index.ts',
}
