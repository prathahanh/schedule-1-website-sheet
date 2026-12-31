# Pharma du Quartier

QG d'équipe pour le jeu vidéo Schedule I. Tout est fictif.

## Mise en ligne (Vercel)

1. Sur vercel.com : **Add New > Project**, importer ce dépôt, **Deploy** (aucun réglage).
2. Dans le projet : **Storage > Create Database > Upstash (Redis)**, offre gratuite, la connecter au projet.
3. **Settings > Environment Variables** : ajouter `SITE_CODE` avec le code de l'organisation.
4. **Deployments > Redeploy**.

Le code n'est jamais écrit dans ce dépôt.

## Suivi automatique

Sur le PC de l'hôte de la partie (Node.js requis) : double-cliquer `sync/DEMARRER-SUIVI.bat`.
Le programme lit la sauvegarde du jeu (sans la modifier) et envoie un résumé au site après chaque sauvegarde.
