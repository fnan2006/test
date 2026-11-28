
const fs = require('fs');
const os = require('os');

module.exports = async (conn, m) => {
  const font = (str) => {
    const map = {};
    [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].forEach((c, i) => map[c] = String.fromCodePoint(0x1D400 + i));
    [...'abcdefghijklmnopqrstuvwxyz'].forEach((c, i) => map[c] = String.fromCodePoint(0x1D41A + i));
    [...'0123456789'].forEach((c, i) => map[c] = String.fromCodePoint(0x1D7CE + i));
    return [...String(str)].map(c => map[c] || c).join('');
  };

  const read = (p) => {
    try { return fs.readFileSync(p, 'utf8').trim(); }
    catch { return null; }
  };

  const delay = ms => new Promise(r => setTimeout(r, ms));

  // CPU LIMIT
  let cpuLimit = os.cpus().length || 1;

  try {
    const v = read('/sys/fs/cgroup/cpu.max').split(/\s+/);
    if (v[0] !== 'max' && +v[0] > 0 && +v[1] > 0)
      cpuLimit = Math.min(cpuLimit, +v[0] / +v[1]);
  } catch {
    try {
      const q = +read('/sys/fs/cgroup/cpu/cpu.cfs_quota_us');
      const p = +read('/sys/fs/cgroup/cpu/cpu.cfs_period_us');
      if (q > 0 && p > 0) cpuLimit = Math.min(cpuLimit, q / p);
    } catch {}
  }

  // CPU USAGE
  const start = process.cpuUsage();
  const time = process.hrtime.bigint();

  await delay(3000);

  const usage = process.cpuUsage(start);
  const elapsed = Number(process.hrtime.bigint() - time) / 1e9;
  const cpuUsage = Math.min(100, (usage.user + usage.system) / 1e6 / elapsed / cpuLimit * 100);

  // RAM
  let ramLimit = os.totalmem();
  let ramUsed = os.totalmem() - os.freemem();

  try {
    const v = read('/sys/fs/cgroup/memory.max');
    if (v && v !== 'max') ramLimit = Math.min(ramLimit, +v);
  } catch {
    try {
      const v = +read('/sys/fs/cgroup/memory/memory.limit_in_bytes');
      if (v > 0 && v < ramLimit) ramLimit = v;
    } catch {}
  }

  try {
    const v = read('/sys/fs/cgroup/memory.current');
    if (v !== null) ramUsed = +v;
  } catch {
    try {
      const v = read('/sys/fs/cgroup/memory/memory.usage_in_bytes');
      if (v !== null) ramUsed = +v;
    } catch {}
  }

  // STORAGE
  let storageTotal = 0;
  let storageUsed = 0;

  try {
    const s = fs.statfsSync('/');
    storageTotal = s.blocks * s.bsize;
    storageUsed = storageTotal - s.bavail * s.bsize;
  } catch {}

  // NETWORK SPEED
  let downloadSpeed = 0;
  let uploadSpeed = 0;

  try {
    const t = Date.now();
    const r = await fetch('https://speed.cloudflare.com/__down?bytes=5000000', {
      signal: AbortSignal.timeout(15000)
    });
    if (!r.ok) throw Error();
    const data = await r.arrayBuffer();
    downloadSpeed = data.byteLength * 8 / ((Date.now() - t) / 1000) / 1e6;
  } catch {}

  try {
    const body = Buffer.alloc(1000000);
    const t = Date.now();
    const r = await fetch('https://speed.cloudflare.com/__up', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body,
      signal: AbortSignal.timeout(15000)
    });
    if (!r.ok) throw Error();
    await r.arrayBuffer();
    uploadSpeed = body.length * 8 / ((Date.now() - t) / 1000) / 1e6;
  } catch {}

  // UPTIME
  const formatTime = (s) => {
    s = Math.floor(s);
    return `${Math.floor(s / 86400)}D ${Math.floor(s % 86400 / 3600)}H ${Math.floor(s % 3600 / 60)}M ${s % 60}S`;
  };

  const botUptime = process.uptime();
  const systemUptime = os.uptime();

  // POLL SENDER
  const sendPoll = async (name, options) => {
    await conn.relayMessage(m.chat, {
      messageContextInfo: {
        botMetadata: {
          botRenderingConfigMetadata: {
            bloksVersioningId: 'cf128c7f3bdf450a1610a750da8aab5061e9a85ad46d29a6ff2083e731c6e66c',
            pixelDensity: 2.75
          }
        }
      },
      pollResultSnapshotMessage: {
        name: font(name),
        pollVotes: options,
        pollType: 'POLL'
      }
    }, {});
  };

  // RESOURCE POLL
  const bar = async (name, used, total, details = '') => {
    const p = Math.max(0, Math.min(100, total > 0 ? used / total * 100 : 0));

    await sendPoll(`${name} | ${p.toFixed(1)}%`, [
      {
        optionName: `${font('USED')} ${p.toFixed(1)}% ${details}`,
        optionVoteCount: String(Math.round(p))
      },
      {
        optionName: `${font('FREE')} ${(100 - p).toFixed(1)}%`,
        optionVoteCount: String(Math.round(100 - p))
      }
    ]);
  };

  // CPU
  await bar('CPU', cpuUsage, 100, `| ${cpuLimit.toFixed(2)} CORE`);
  await delay(400);

  // RAM
  await bar('RAM', ramUsed, ramLimit,
    `| ${(ramUsed / 1024**3).toFixed(2)} / ${(ramLimit / 1024**3).toFixed(2)} GB`
  );
  await delay(400);

  // STORAGE
  await bar('STORAGE', storageUsed, storageTotal,
    `| ${(storageUsed / 1024**3).toFixed(2)} / ${(storageTotal / 1024**3).toFixed(2)} GB`
  );
  await delay(400);

  // DOWNLOAD
  await sendPoll('DOWNLOAD SPEED', [{
    optionName: `${font('DOWNLOAD')} | ${downloadSpeed.toFixed(2)} MBPS`,
    optionVoteCount: String(Math.round(downloadSpeed * 100))
  }]);
  await delay(400);

  // UPLOAD
  await sendPoll('UPLOAD SPEED', [{
    optionName: `${font('UPLOAD')} | ${uploadSpeed.toFixed(2)} MBPS`,
    optionVoteCount: String(Math.round(uploadSpeed * 100))
  }]);
  await delay(400);

  // UPTIME
  await sendPoll('UPTIME', [
    {
      optionName: `${font('PROCESS')} | ${formatTime(botUptime)}`,
      optionVoteCount: '100'
    },
    {
      optionName: `${font('SYSTEM')} | ${formatTime(systemUptime)}`,
      optionVoteCount: '100'
    }
  ]);

  return 'SERVER MONITOR COMPLETED';
};
