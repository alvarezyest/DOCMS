// Set or reset the admin password from the server's terminal:
//   node reset-password.js
// Every existing login session is ended.
const readline = require('node:readline');
const auth = require('./auth');

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    let muted = false;
    rl._writeToOutput = (s) => {
      if (!muted) process.stdout.write(s);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    muted = true; // hide what is typed after the prompt is shown
  });
}

(async () => {
  console.log(auth.hasPassword() ? 'Reset password admin.' : 'Buat password admin.');
  const password = await askHidden('Password baru: ');
  const problem = auth.validatePassword(password);
  if (problem) {
    console.error(`Gagal: ${problem}.`);
    process.exit(1);
  }
  const confirm = await askHidden('Ulangi password: ');
  if (password !== confirm) {
    console.error('Gagal: kedua password tidak sama.');
    process.exit(1);
  }
  auth.setPassword(password);
  console.log('Password tersimpan. Semua sesi login lama sudah diakhiri.');
})();
