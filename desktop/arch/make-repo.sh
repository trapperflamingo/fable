#!/bin/sh
# Turns a folder holding Fable's package into a signed download source for pacman:
#   sh desktop/arch/make-repo.sh folder
# It needs pacman's repo-add, and the private key already in gpg. Everything it makes goes in the
# release beside the package, because pacman looks for them at the same address.
set -eu
cd "$1"
set -- fable-studio-*-any.pkg.tar.zst
[ $# = 1 ] && [ -f "$1" ] || { echo "There should be exactly one package here."; exit 1; }
print="$(gpg --batch --with-colons --list-secret-keys | awk -F: '/^fpr/{print $10; exit}')"
[ -n "$print" ] || { echo "There's no private key in gpg."; exit 1; }
gpg --batch --yes --local-user "$print" --detach-sign "$1"
repo-add --quiet --sign --key "$print" fable.db.tar.gz "$1"
# repo-add makes links, which a release can't hold.
for f in fable.db fable.files; do
  rm -f "$f" "$f.sig"; mv "$f.tar.gz" "$f"; mv "$f.tar.gz.sig" "$f.sig"
  gpg --batch --verify "$f.sig" "$f" 2>/dev/null
done
gpg --batch --armor --export "$print" > fable-signing-key.asc
echo "Signed by $print"; ls
