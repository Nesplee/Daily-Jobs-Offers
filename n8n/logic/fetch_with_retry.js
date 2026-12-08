// LinkedIn (429) et Adzuna (503) : une requête après l'autre, puis nouvelles
// passes sur les seules requêtes en échec. Le « Retry On Fail » de n8n ne le
// fait pas : avec onError il ne relance que si la PREMIÈRE requête échoue, et
// il rejoue alors tout le lot.
// Le message d'erreur ne reprend ni l'URL ni le corps (clés Adzuna dans l'URL).
async function fetchAll(requests, send, sleep, { intervalMs, retryDelaysMs }) {
  const results = new Array(requests.length);
  let pending = requests.map((_, i) => i);
  for (const delay of [0, ...retryDelaysMs]) {
    if (!pending.length) break;
    if (delay) await sleep(delay);
    const failed = [];
    for (const [n, i] of pending.entries()) {
      if (n) await sleep(intervalMs);
      try {
        results[i] = { body: await send(requests[i]) };
      } catch (e) {
        const status = e.httpCode || e.statusCode || (e.response && e.response.status)
          || (String(e.message).match(/status code (\d{3})/) || [])[1];
        results[i] = { error: { message: status ? 'Request failed with status code ' + status : String(e.code || 'requête en échec') } };
        failed.push(i);
      }
    }
    pending = failed;
  }
  return results;
}

module.exports = { fetchAll };
