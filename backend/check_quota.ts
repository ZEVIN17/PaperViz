import { getUserQuotaInfo } from './lib/quota';

async function main() {
    const userId = '4fc08fb4-96c5-417c-bc05-1eb0097c4a8f';
    try {
        const info = await getUserQuotaInfo(userId);
        console.log(JSON.stringify(info, null, 2));
    } catch (e) {
        console.error(e);
    }
}

main();
