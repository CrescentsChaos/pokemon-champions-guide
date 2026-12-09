
const BASE_URL = "https://championsbattledata.com/api";

async function getTopPokemon(format, limit = 30, season = "Current") {
    const url = `${BASE_URL}/rankings?format=${format}&limit=${limit}&season=${season}`;

    const response = await fetch(url);

    if (!response.ok) {
        throw new Error(`Failed to fetch ${format}: ${response.status}`);
    }

    const data = await response.json();

    return data.rankings;
}

async function main() {
    const [singles, doubles] = await Promise.all([
        getTopPokemon("Singles", 30),
        getTopPokemon("Doubles", 30)
    ]);

    console.log("\n===== SINGLES TOP 30 =====");

    singles.forEach(p => {
        console.log(`${p.position}. ${p.name}`);
    });

    console.log("\n===== DOUBLES TOP 30 =====");

    doubles.forEach(p => {
        console.log(`${p.position}. ${p.name}`);
    });
}

main().catch(console.error);
