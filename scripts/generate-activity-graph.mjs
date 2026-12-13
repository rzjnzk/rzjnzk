// Renders a 31-day public contribution graph as a standalone SVG.
//
// Only public data is used. The GitHub token is read from GITHUB_TOKEN and
// is never printed. Contributions are counted from typed contribution
// lists and each item is dropped unless its repository is public, so the
// anonymised private counts in the contribution calendar are never used.
//
// Usage: node scripts/generate-activity-graph.mjs <output.svg> [--sample]

import { writeFileSync } from 'node:fs';

const LOGIN = process.env.GRAPH_LOGIN || 'rzjnzk';
const DAYS = 31;
const outPath = process.argv[2];
const useSample = process.argv.includes('--sample');

if (!outPath)
{
	console.error('Usage: node generate-activity-graph.mjs <output.svg> [--sample]');
	process.exit(2);
}

const dayKey = (date) => date.toISOString().slice(0, 10);

const buildDays = () =>
{
	const now = new Date();
	const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
	const days = [];
	for (let i = DAYS - 1; i >= 0; i--)
	{
		days.push(new Date(today.getTime() - i * 86400000));
	}
	return days;
};

const QUERY = `
query($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) {
    contributionsCollection(from: $from, to: $to) {
      commitContributionsByRepository(maxRepositories: 100) {
        repository { isPrivate }
        contributions(first: 100) { nodes { occurredAt commitCount } }
      }
      issueContributions(first: 100) {
        nodes { occurredAt issue { repository { isPrivate } } }
      }
      pullRequestContributions(first: 100) {
        nodes { occurredAt pullRequest { repository { isPrivate } } }
      }
      pullRequestReviewContributions(first: 100) {
        nodes { occurredAt pullRequest { repository { isPrivate } } }
      }
    }
  }
}`;

const fetchCounts = async (days) =>
{
	const token = process.env.GITHUB_TOKEN;
	if (!token)
	{
		throw new Error('GITHUB_TOKEN is not set');
	}
	const response = await fetch('https://api.github.com/graphql', {
		method: 'POST',
		headers: {
			Authorization: 'bearer ' + token,
			'Content-Type': 'application/json',
			'User-Agent': 'rzjnzk-activity-graph',
		},
		body: JSON.stringify({
			query: QUERY,
			variables: {
				login: LOGIN,
				from: days[0].toISOString(),
				to: new Date().toISOString(),
			},
		}),
	});
	if (!response.ok)
	{
		throw new Error('GraphQL request failed with HTTP ' + response.status);
	}
	const json = await response.json();
	if (json.errors || !json.data || !json.data.user)
	{
		throw new Error('GraphQL query failed (' + (json.errors ? json.errors.length : 0) + ' errors)');
	}
	const collection = json.data.user.contributionsCollection;
	const counts = new Map(days.map((d) => [dayKey(d), 0]));
	const add = (occurredAt, amount) =>
	{
		const key = occurredAt.slice(0, 10);
		if (counts.has(key))
		{
			counts.set(key, counts.get(key) + amount);
		}
	};
	for (const group of collection.commitContributionsByRepository)
	{
		if (group.repository.isPrivate !== false)
		{
			continue;
		}
		for (const node of group.contributions.nodes)
		{
			add(node.occurredAt, node.commitCount);
		}
	}
	for (const node of collection.issueContributions.nodes)
	{
		if (node.issue.repository.isPrivate === false)
		{
			add(node.occurredAt, 1);
		}
	}
	for (const node of collection.pullRequestContributions.nodes)
	{
		if (node.pullRequest.repository.isPrivate === false)
		{
			add(node.occurredAt, 1);
		}
	}
	for (const node of collection.pullRequestReviewContributions.nodes)
	{
		if (node.pullRequest.repository.isPrivate === false)
		{
			add(node.occurredAt, 1);
		}
	}
	return counts;
};

const sampleCounts = (days) =>
{
	const counts = new Map();
	days.forEach((d, i) => counts.set(dayKey(d), Math.max(0, Math.round(6 + 5 * Math.sin(i / 2.3) + (i % 4)))));
	return counts;
};

const niceStep = (max) =>
{
	const rough = Math.max(max, 4) / 4;
	const magnitude = 10 ** Math.floor(Math.log10(rough));
	for (const m of [1, 2, 5, 10])
	{
		if (m * magnitude >= rough)
		{
			return m * magnitude;
		}
	}
	return 10 * magnitude;
};

const render = (days, counts) =>
{
	const width = 900;
	const height = 320;
	const left = 64;
	const right = 28;
	const top = 62;
	const bottom = 62;
	const plotW = width - left - right;
	const plotH = height - top - bottom;
	const values = days.map((d) => counts.get(dayKey(d)));
	const step = niceStep(Math.max(...values));
	const yMax = step * 4;
	const x = (i) => left + (plotW * i) / (days.length - 1);
	const y = (v) => top + plotH - (plotH * v) / yMax;
	const points = values.map((v, i) => x(i).toFixed(1) + ',' + y(v).toFixed(1));
	const area = 'M' + x(0).toFixed(1) + ',' + y(0).toFixed(1) + ' L' + points.join(' L') + ' L' + x(days.length - 1).toFixed(1) + ',' + y(0).toFixed(1) + ' Z';
	const out = [];
	out.push('<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="' + LOGIN + "'s Contribution Graph" + '">');
	out.push('<defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#58a6ff" stop-opacity="0.35"/><stop offset="1" stop-color="#58a6ff" stop-opacity="0"/></linearGradient></defs>');
	out.push('<rect x="0.5" y="0.5" width="' + (width - 1) + '" height="' + (height - 1) + '" rx="6" fill="#0d1117" stroke="#30363d"/>');
	out.push('<text x="' + width / 2 + '" y="34" text-anchor="middle" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="20" font-weight="600" fill="#58a6ff">' + LOGIN + "'s Contribution Graph" + '</text>');
	for (let t = 0; t <= 4; t++)
	{
		const v = step * t;
		out.push('<line x1="' + left + '" y1="' + y(v).toFixed(1) + '" x2="' + (width - right) + '" y2="' + y(v).toFixed(1) + '" stroke="#30363d" stroke-dasharray="3 4"/>');
		out.push('<text x="' + (left - 10) + '" y="' + (y(v) + 4).toFixed(1) + '" text-anchor="end" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="12" fill="#8b949e">' + v + '</text>');
	}
	out.push('<path d="' + area + '" fill="url(#fill)"/>');
	out.push('<polyline points="' + points.join(' ') + '" fill="none" stroke="#58a6ff" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>');
	days.forEach((d, i) =>
	{
		const label = String(d.getUTCDate());
		out.push('<circle cx="' + x(i).toFixed(1) + '" cy="' + y(values[i]).toFixed(1) + '" r="3.5" fill="#0d1117" stroke="#58a6ff" stroke-width="2"><title>' + dayKey(d) + ': ' + values[i] + '</title></circle>');
		out.push('<text x="' + x(i).toFixed(1) + '" y="' + (top + plotH + 20) + '" text-anchor="middle" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="11" fill="#8b949e">' + label + '</text>');
	});
	const first = days[0].toLocaleString('en-AU', { month: 'short', timeZone: 'UTC' });
	const last = days[days.length - 1].toLocaleString('en-AU', { month: 'short', timeZone: 'UTC' });
	const range = first === last ? first : first + ' to ' + last;
	out.push('<text x="' + (left + plotW / 2) + '" y="' + (height - 16) + '" text-anchor="middle" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="12" fill="#8b949e">Days (' + range + ', UTC)</text>');
	out.push('<text transform="translate(16 ' + (top + plotH / 2) + ') rotate(-90)" text-anchor="middle" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="12" fill="#8b949e">Public contributions</text>');
	out.push('</svg>');
	return out.join('\n') + '\n';
};

const days = buildDays();
const counts = useSample ? sampleCounts(days) : await fetchCounts(days);
writeFileSync(outPath, render(days, counts));
const total = [...counts.values()].reduce((a, b) => a + b, 0);
console.log('Wrote ' + outPath + ' covering ' + DAYS + ' days with ' + total + ' public contributions.');
