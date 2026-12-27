#!/bin/sh
cd /root/bot_wa || exit 1

if pgrep -f "node --env-file-if-exists=.env index.js" >/dev/null 2>&1; then
  exit 0
fi

# Ambil pembaruan bila jaringan tersedia, tetapi tetap jalankan versi lokal bila gagal.
git pull >> bot.log 2>&1 || true
nohup npm start >> bot.log 2>&1 &
