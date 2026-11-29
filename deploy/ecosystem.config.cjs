// pm2 process definition for Hana on the Oracle server.
module.exports = {
  apps: [
    {
      name: "hana",
      cwd: "/srv/hana",
      script: "node_modules/next/dist/bin/next",
      args: "start -p 3000 -H 127.0.0.1",
      env: { NODE_ENV: "production" },
      // Leave most of the 12 GB server free for other projects.
      max_memory_restart: "1500M",
      node_args: "--max-old-space-size=1024",
      instances: 1,
      autorestart: true,
      kill_timeout: 5000,
    },
  ],
};
