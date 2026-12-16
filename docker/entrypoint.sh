#!/bin/sh
# Mimir container entrypoint.
# - Keeps an SSH deploy key in the data volume (generated on first boot; its public half is printed
#   so it can be added to the vault repository with write access).
# - On first boot, clones MIMIR_GIT_REMOTE into MIMIR_VAULT_DIR; without a remote, creates a vault.
set -eu

VAULT_DIR="${MIMIR_VAULT_DIR:-/data/vault}"
SSH_DIR="${MIMIR_SSH_DIR:-/data/ssh}"
KEY="$SSH_DIR/id_ed25519"

if [ -n "${MIMIR_GIT_REMOTE:-}" ]; then
  mkdir -p "$SSH_DIR"
  chmod 700 "$SSH_DIR"
  if [ ! -f "$KEY" ]; then
    ssh-keygen -q -t ed25519 -N '' -C "mimir@$(hostname)" -f "$KEY"
  fi
  echo "mimir deploy key (add to the vault repo with write access): $(cat "$KEY.pub")"
  export GIT_SSH_COMMAND="ssh -i $KEY -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=$SSH_DIR/known_hosts"
  if [ -d "$VAULT_DIR/.git" ]; then
    # Pick up edits made elsewhere (e.g. SCHEMA.md changed via git) before the server reads them.
    git -C "$VAULT_DIR" pull --ff-only --quiet || echo "warning: could not fast-forward the vault; continuing"
  fi
  if [ ! -d "$VAULT_DIR/.git" ]; then
    mkdir -p "$VAULT_DIR"
    if [ -z "$(ls -A "$VAULT_DIR")" ]; then
      echo "cloning $MIMIR_GIT_REMOTE into $VAULT_DIR"
      git clone "$MIMIR_GIT_REMOTE" "$VAULT_DIR"
    else
      echo "refusing to clone: $VAULT_DIR is not empty and not a git repository" >&2
      exit 1
    fi
  fi
elif [ ! -f "$VAULT_DIR/mimir.config.json" ]; then
  node /app/dist/cli.js init "$VAULT_DIR" --lang "${MIMIR_LANG:-en}" < /dev/null
fi

exec "$@"
