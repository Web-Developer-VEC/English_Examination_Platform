const { Readable } = require("stream");

const getAllowedHosts = () => {
  const hosts = new Set([
    "datavec.s3.ap-south-1.amazonaws.com",
    "adminvec.s3.ap-south-1.amazonaws.com",
  ]);
  const bucket = process.env.AWS_BUCKET_NAME;
  const region = process.env.AWS_REGION;
  if (bucket && region) {
    hosts.add(`${bucket}.s3.${region}.amazonaws.com`);
  }
  if (bucket) {
    hosts.add(`${bucket}.s3.amazonaws.com`);
  }
  return hosts;
};

/**
 * Streams S3 audio with CORS headers and Range support so Web Audio API
 * GainNode can boost volume above 100%.
 */
const proxyAudio = async (req, res) => {
  try {
    const rawUrl = req.query.url;
    if (!rawUrl || typeof rawUrl !== "string") {
      return res.status(400).json({ success: false, message: "Missing audio url." });
    }

    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return res.status(400).json({ success: false, message: "Invalid audio url." });
    }

    if (parsed.protocol !== "https:" || !getAllowedHosts().has(parsed.hostname)) {
      return res.status(403).json({ success: false, message: "Audio host not allowed." });
    }

    const upstreamHeaders = {};
    if (req.headers.range) {
      upstreamHeaders.Range = req.headers.range;
    }

    const upstream = await fetch(parsed.toString(), { headers: upstreamHeaders });
    if (!upstream.ok && upstream.status !== 206) {
      return res.status(upstream.status).end();
    }

    res.status(upstream.status);
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cache-Control", "public, max-age=3600");

    for (const header of [
      "content-type",
      "content-length",
      "content-range",
      "accept-ranges",
    ]) {
      const val = upstream.headers.get(header);
      if (val) res.setHeader(header, val);
    }

    if (!upstream.body) {
      return res.end();
    }

    Readable.fromWeb(upstream.body).pipe(res);
  } catch (error) {
    console.error("Audio proxy error:", error.message);
    if (!res.headersSent) {
      res.status(500).json({ success: false, message: "Failed to stream audio." });
    } else {
      res.end();
    }
  }
};

module.exports = { proxyAudio };
