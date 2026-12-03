const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env.development") });
const { spawn } = require("child_process");
const fs = require("fs");
const chalk = require("chalk");
const { Resend } = require("resend");
const groups = require("./test-groups");

// ---------------------- CONFIG ----------------------
const groupName = process.argv[2] || "signalement-arrivee";
const outputPath = path.join(__dirname, "output.txt");

if (!groups[groupName]) {
  console.error(chalk.red(`Groupe inconnu: ${groupName}`));
  process.exit(1);
}

// Déclaration API mail via .env uniquement
const RESEND_API_KEY = process.env.RESEND_API_KEY;
if (!RESEND_API_KEY) {
  console.error(chalk.red("Erreur : RESEND_API_KEY est introuvable dans le fichier .env"));
  process.exit(1);
}

// Déclaration adresse mail qui reçoit la notification,
/*---------------------------------------------------------------------------*/
const MAIL_TO = process.env.MAIL_TO || "faniloniainaramahenintsoa@gmail.com";
/*--------------------------------------------------------------------------------*/

const resend = new Resend(RESEND_API_KEY);

const commands = groups[groupName];
let fullLogContent = `=== RAPPORT D'EXECUTION CUCUMBER - GROUPE: ${groupName} ===\n\n`;
const failedProfiles = [];

console.log(chalk.yellow(`\n Exécution du groupe "${groupName}" avec enregistrement dans output.txt...\n`));

let index = 0;

// ---------------------- EXECUTION EN SERIE ----------------------
async function runNextProfile() {
  if (index >= commands.length) {
    // 1. Fin de tous les tests : sauvegarde du fichier output.txt
    fs.writeFileSync(outputPath, fullLogContent, "utf8");
    console.log(chalk.green(`\n Rapport complet sauvegardé dans : ${outputPath}\n`));

    // 2. Vérification des échecs et envoi de l'e-mail via Resend
    if (failedProfiles.length > 0) {
      console.log(chalk.red(` ${failedProfiles.length} profil(s) en échec : ${failedProfiles.join(", ")}`));
      await envoyerEmailEchec(failedProfiles, fullLogContent);
    } else {
      console.log(chalk.green(` Tous les tests ont réussi avec succès !`));
    }
    return;
  }

  const cmd = commands[index];
  const profileMatch = cmd.match(/--profile (\S+)/);
  const profileName = profileMatch ? profileMatch[1] : `cmd-${index}`;
  index++;

  console.log(chalk.blue(`Lancement du profil : ${profileName}...`));
  fullLogContent += `\n----------------------------------------\nPROFILE: ${profileName}\n----------------------------------------\n`;

  const child = spawn(cmd, { shell: true, stdio: "pipe" });

  child.stdout.on("data", (data) => {
    const text = data.toString();
    process.stdout.write(text);
    fullLogContent += text;
  });

  child.stderr.on("data", (data) => {
    const text = data.toString();
    process.stderr.write(chalk.red(text));
    fullLogContent += text;
  });

  child.on("close", (code) => {
    if (code === 0) {
      console.log(chalk.green(`Succès : ${profileName}\n`));
      fullLogContent += `\n[STATUT] : SUCCES\n`;
    } else {
      console.error(chalk.red(` Échec : ${profileName} (code ${code})\n`));
      fullLogContent += `\n[STATUT] : ECHEC (code ${code})\n`;
      failedProfiles.push(profileName);
    }
    // Passer au profil suivant
    runNextProfile();
  });
}

// ----------------------fonction pour  ENVOI EMAIL (RESEND) ----------------------
async function envoyerEmailEchec(profilesEnEchec, logsComplets) {
  try {
    const { data, error } = await resend.emails.send({
      from: "Bot Tests Troov <onboarding@resend.dev>",
      to: [MAIL_TO],
      subject: ` [ALERTE TROOV] Échec sur ${profilesEnEchec.length} test(s) - Groupe: ${groupName}`,
      html: `
        <h3>Bonjour,</h3>
        <p>L'exécution des tests automatisés pour le groupe <strong>${groupName}</strong> a détecté des échecs.</p>
        <p><strong>Profils en échec (${profilesEnEchec.length}) :</strong></p>
        <ul>
          ${profilesEnEchec.map((p) => `<li><code>${p}</code></li>`).join("")}
        </ul>
        <p>Veuillez trouver ci-joint le fichier de rapport complet (<code>output.txt</code>).</p>
      `,
      attachments: [
        {
          filename: "output.txt",
          content: Buffer.from(logsComplets, "utf-8"),
        },
      ],
    });

    if (error) {
      console.error(chalk.red(`Erreur Resend :`), error);
    } else {
      console.log(chalk.green(`E-mail d'alerte envoyé avec succès ! (ID: ${data.id})`));
    }
  } catch (err) {
    console.error(chalk.red(`Erreur inattendue lors de l'envoi de l'e-mail :`), err);
  }
}
/*----------------------------------------------------------------------------------------------------*/

// Démarrer l'exécution
runNextProfile();