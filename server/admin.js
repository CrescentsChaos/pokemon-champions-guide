'use strict';
/** node server/admin.js enable | disable | flags | void <matchId> [reason] | ban <uid> [reason] | unban <uid> */
const { boot } = require('./ranked/boot.js');
(async () => {
    const [cmd, a, ...rest] = process.argv.slice(2);
    const { db, service } = boot();
    if (cmd === 'enable' || cmd === 'disable') await service.setLive(cmd === 'enable');
    else if (cmd === 'status') {
        const get = async (p) => (await db.ref(p).once('value')).val();
        const last = Math.max((await get('ranked/config/heartbeat')) || 0, (await get('ranked/config/lastSlow')) || 0);
        console.log('server ranked enabled:', (await get('ranked/config/live')) === true);
        console.log('last server heartbeat:', last ? Math.round((Date.now() - last) / 1000) + 's ago' : 'never');
        console.log('queued:', JSON.stringify((await get('ranked/queue')) || {}));
        console.log('stuck in a match:', JSON.stringify((await get('ranked/active')) || {}));
    }
    else if (cmd === 'flags') console.log(JSON.stringify((await db.ref('ranked/flags').once('value')).val(), null, 2));
    else if (cmd === 'void' && a) console.log(await service.voidMatch(a, rest.join(' ')));
    else if (cmd === 'ban' && a) await service.ban(a, rest.join(' '));
    else if (cmd === 'unban' && a) await db.ref('ranked/bans/' + a).remove();
    else { console.error('usage: enable | disable | status | flags | void <matchId> | ban <uid> | unban <uid>'); process.exitCode = 1; }
    process.exit();
})().catch((e) => { console.error(e); process.exit(1); });
