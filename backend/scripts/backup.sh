#!/usr/bin/env bash
# Backup diário do banco + arquivos enviados. Guarda os últimos 14.
# Coloque no cron do usuário calldosgames:  30 4 * * * bash /opt/calldosgames/app/backend/scripts/backup.sh
#
# Os arquivos têm as conversas de todo mundo: só o usuário que faz o backup consegue ler.
# Para também criptografar, crie /opt/calldosgames/backup.senha (passo a passo no DEPLOY.md, "Backup").
set -euo pipefail
umask 077
DEST=/var/lib/calldosgames/backups
SENHA=/opt/calldosgames/backup.senha
mkdir -p "$DEST"
chmod 700 "$DEST"
STAMP=$(date +%F)
DB_URL=$(grep -E "^DATABASE_URL=" /opt/calldosgames/app/backend/.env | cut -d= -f2-)

EXT=""
if [[ -e "$SENHA" ]]; then
  # existe mas não dá para usar: para aqui, em vez de guardar aberto achando que está protegido
  [[ -r "$SENHA" && -s "$SENHA" ]] || { echo "ERRO: não consigo ler $SENHA (ou está vazio)" >&2; exit 1; }
  command -v gpg >/dev/null || { echo "ERRO: falta o gpg (sudo apt install gnupg)" >&2; exit 1; }
  EXT=".gpg"
fi

fechar() {
  if [[ -n "$EXT" ]]; then
    gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-file "$SENHA" --symmetric --cipher-algo AES256 --output "$DEST/provisorio"
  else
    cat > "$DEST/provisorio"
  fi
}
# grava num provisório e só dá o nome no fim (se algo falha, o script para antes): backup pela metade não fica com cara de bom
pg_dump --format=custom --dbname="$DB_URL" | fechar
mv "$DEST/provisorio" "$DEST/db-$STAMP.dump$EXT"
tar -cz -C /var/lib/calldosgames uploads | fechar
mv "$DEST/provisorio" "$DEST/uploads-$STAMP.tar.gz$EXT"

ls -1t "$DEST"/db-*.dump* | tail -n +15 | xargs -r rm --
ls -1t "$DEST"/uploads-*.tar.gz* | tail -n +15 | xargs -r rm --
