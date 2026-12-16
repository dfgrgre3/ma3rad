const fs = require('node:fs');
const path = require('node:path');

const schemaPath = path.join(__dirname, 'schema.sql');

module.exports = (req, res) => {
  const url = req.url || '/';

  if (url === '/sync/health' || url === '/health') {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        ok: true,
        service: 'sync-server',
        schemaLoaded: fs.existsSync(schemaPath),
      })
    );
    return;
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(
    JSON.stringify({
      ok: true,
      service: 'sync-server',
      path: url,
    })
  );
};
