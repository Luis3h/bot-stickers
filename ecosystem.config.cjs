module.exports = {
  apps: [
    {
      name: 'bot-stickers',
      // pm2 vigila al watchdog, que a su vez reinicia el bot si el proceso
      // muere o si deja de latir en data/health.json.
      script: 'scripts/watchdog.mjs',
      interpreter: 'node',
      cwd: __dirname,
      autorestart: true,
      max_restarts: 30,
      min_uptime: '60s',
      restart_delay: 5000,
      out_file: 'logs/pm2-out.log',
      error_file: 'logs/pm2-error.log',
      time: true,
    },
  ],
}
