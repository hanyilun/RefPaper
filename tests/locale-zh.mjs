// Pin Chinese fixtures before loading UI modules or spawning CLI commands.
// The shell running the test suite may be using the English CLI.
process.env.MOODBOARD_LANG = 'zh';
