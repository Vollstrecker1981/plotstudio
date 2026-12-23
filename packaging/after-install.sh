#!/bin/sh
set -e
cp "/opt/PlotStudio/resources/70-plotstudio.rules" /usr/lib/udev/rules.d/70-plotstudio.rules
udevadm control --reload || true
udevadm trigger --subsystem-match=usb || true
ln -sf /opt/PlotStudio/plotstudio /usr/bin/plotstudio
# Electron's sandbox helper needs these rights on systems without unprivileged user namespaces.
chmod 4755 /opt/PlotStudio/chrome-sandbox || true
cat > /usr/bin/plotstudio-mcp <<'S'
#!/bin/sh
ELECTRON_RUN_AS_NODE=1 exec /opt/PlotStudio/plotstudio /opt/PlotStudio/resources/app/dist/engine/mcp-stdio.js "$@"
S
chmod 755 /usr/bin/plotstudio-mcp
