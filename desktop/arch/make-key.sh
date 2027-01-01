#!/bin/sh
# Makes the key that signs Fable's pacman packages. Run it once, on your own computer:
#   sh desktop/arch/make-key.sh
# It never leaves this computer unless you put it somewhere. README.md, under "Updates", says what to do with it.
set -eu
out="$HOME/fable-signing-key"
[ -e "$out" ] && { echo "There's already a key in $out. Keep it: a new one would stop everyone's updates."; exit 1; }
umask 077; mkdir "$out"; GNUPGHOME="$(mktemp -d)"; export GNUPGHOME; trap 'gpgconf --kill gpg-agent 2>/dev/null; rm -rf "$GNUPGHOME"' EXIT
gpg --batch --quiet --passphrase '' --quick-generate-key 'Fable packages <147541968+trapperflamingo@users.noreply.github.com>' ed25519 sign never
print="$(gpg --batch --with-colons --list-keys | awk -F: '/^fpr/{print $10; exit}')"
gpg --batch --armor --export-secret-keys "$print" > "$out/PRIVATE-KEY.asc"
gpg --batch --armor --export "$print" > "$out/fable-signing-key.asc"
cp "$GNUPGHOME/openpgp-revocs.d/$print.rev" "$out/revoke-if-stolen.rev"
echo "$print" > "$out/fingerprint.txt"
cat <<END

Made in $out

  PRIVATE-KEY.asc        Secret. Never send it to anyone or paste it in a chat.
  revoke-if-stolen.rev   Secret too. It cancels the key if someone else gets it.
  fable-signing-key.asc  Public. Releases include it.
  fingerprint.txt        Public: $print

Copy the whole folder somewhere safe, such as a USB stick or a password manager.
END
