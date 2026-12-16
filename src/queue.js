// Queue consumer for work that takes longer than a screen request: reading ideas and writing their vectors.
exports.handler = async (event) => {
  const payload = (event && (event.body || event.payload)) || event || {};
  console.log(JSON.stringify({ job: payload.kind || 'unknown' }));
};
