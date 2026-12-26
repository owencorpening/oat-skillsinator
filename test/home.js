// Points the extension at a made-up home folder. Windows goes by USERPROFILE,
// the others by HOME; with only HOME set, a test on Windows would read the
// skills of whoever runs it.
module.exports = dir => {
  process.env.HOME = dir;
  process.env.USERPROFILE = dir;
  if (require('os').homedir() !== dir) throw new Error('the made-up home folder is not in use');
};
