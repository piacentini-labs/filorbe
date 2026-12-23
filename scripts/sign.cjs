// Point d'extension UNIQUE de la signature Windows (docs/ARCHITECTURE.md §13.1).
// v1 : SIGNING_MODE=none -> aucun effet, volontairement explicite. Pour signer plus tard : renseigner SIGNING_MODE (pfx|azure|custom)
// et les secrets par variables d'environnement ; ne jamais écrire de secret dans le dépôt.
exports.default = async function sign(config) {
  const mode = process.env.SIGNING_MODE || 'none';
  if (mode === 'none') { console.log(`  • signature ignorée (SIGNING_MODE=none) : ${config.path}`); return; }
  throw new Error(`SIGNING_MODE=${mode} : implémentation à ajouter ici (signtool/service cloud). Horodatage : TIMESTAMP_URL.`);
};
