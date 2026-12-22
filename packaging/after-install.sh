#!/bin/sh
set -e
cp "/opt/Klinge/resources/70-klinge.rules" /usr/lib/udev/rules.d/70-klinge.rules
udevadm control --reload || true
udevadm trigger --subsystem-match=usb || true
ln -sf /opt/Klinge/klinge /usr/bin/klinge
# Electron's sandbox helper needs these rights on systems without unprivileged user namespaces.
chmod 4755 /opt/Klinge/chrome-sandbox || true
cat > /usr/bin/klinge-mcp <<'S'
#!/bin/sh
ELECTRON_RUN_AS_NODE=1 exec /opt/Klinge/klinge /opt/Klinge/resources/app/dist/engine/mcp-stdio.js "$@"
S
chmod 755 /usr/bin/klinge-mcp
