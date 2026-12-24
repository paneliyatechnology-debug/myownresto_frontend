const {X509Certificate} = require('node:crypto');
function verifier({origin,fingerprint}) {
  const host = new URL(origin).hostname;
  return function verify(request, callback) {
    if (request.hostname !== host) return callback(-3);
    let valid = false;
    try {
      const cert = new X509Certificate(request.certificate.data);
      const now = Date.now();
      valid = cert.fingerprint256 === fingerprint && cert.checkIP(host) === host &&
        Date.parse(cert.validFrom) <= now && now < Date.parse(cert.validTo);
    } catch { /* Unreadable certificates must fail closed. */ }
    callback(valid ? 0 : -2);
  };
}
module.exports = {verifier};
