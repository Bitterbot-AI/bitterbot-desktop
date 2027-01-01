#!/bin/bash
# Installed with the signed Linux x64 release. Always run as the desktop user.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
if [[ ! -t 0 || ! -t 1 || $# != 0 || $EUID == 0 ]]; then
  echo 'Use a terminal as your normal Ubuntu user. No packages changed.' >&2
  exit 1
fi
temp=""
finish() {
  local rc=$?
  if [[ -n "$temp" ]]; then
    rm -f "$temp/key" "$temp/key.gpg" "$temp/toolkit.list"
    rmdir "$temp"
  fi
  if [[ "$rc" != 0 ]]; then echo 'Setup stopped. Review the message above and check again in Compute.'; fi
  read -r -p "Press Enter to close. " _ || true
}
trap finish EXIT
if [[ $(uname -m) != x86_64 ]] || ! grep -qx 'ID=ubuntu' /etc/os-release || ! grep -Eq '^VERSION_ID="?24\.04"?$' /etc/os-release; then
  echo 'Automatic installation requires Ubuntu 24.04 x64.'
  exit 1
fi
cd /
packages=()
wsl=false
if grep -qi microsoft /proc/sys/kernel/osrelease; then wsl=true; fi
gpu=false
if /usr/lib/wsl/lib/nvidia-smi -L 2>/dev/null | grep -q '^GPU ' || nvidia-smi -L 2>/dev/null | grep -q '^GPU '; then
  gpu=true
elif "$wsl"; then
  echo 'Install or update your NVIDIA driver in Windows. Reopen WSL2 and try again.'
  exit 1
elif ! grep -qsx 0x10de /sys/bus/pci/devices/*/vendor; then
  echo 'No NVIDIA device detected. You can use donated compute without hosting.'
  exit 1
else
  packages+=(ubuntu-drivers-common)
fi
if [[ -e /mnt/wsl/docker-desktop ]] || docker info --format '{{.OperatingSystem}}' 2>/dev/null | grep -qi 'Docker Desktop'; then
  echo 'Enable integration for this distro in Docker Desktop and check GPU support there.'
  exit 1
fi
if ! command -v docker >/dev/null; then
  packages+=(docker.io docker-buildx)
elif ! docker buildx version >/dev/null 2>&1; then
  if dpkg-query -W -f='${Status}' docker-ce-cli 2>/dev/null | grep -q 'install ok installed'; then
    packages+=(docker-buildx-plugin)
  else
    packages+=(docker-buildx)
  fi
fi
toolkit=false
if ! command -v nvidia-ctk >/dev/null; then
  packages+=(ca-certificates curl gnupg)
  toolkit=true
fi
if (( ${#packages[@]} == 0 )) && docker info --format '{{if index .Runtimes "nvidia"}}yes{{end}}' 2>/dev/null | grep -qx yes; then
  echo 'Docker and NVIDIA tools are already installed. Check isolation in Compute.'
  exit 0
fi
echo 'Bitterbot GPU hosting prerequisites'
echo 'This prepares Docker on this computer. It does not enable sharing or payments.'
if (( ${#packages[@]} )); then echo "Ubuntu packages: ${packages[*]}"; fi
if ! "$gpu"; then echo 'Install the Ubuntu-recommended NVIDIA driver. A reboot may be needed.'; fi
if "$toolkit"; then echo 'Install NVIDIA Container Toolkit using its signed package repository if needed.'; fi
echo 'Configure the NVIDIA runtime and restart Docker if needed. Running containers could stop.'
echo 'Docker group membership grants root-level access. This installer never adds users to it.'
read -r -p 'Proceed with these changes? [y/N] ' answer
case "$answer" in y|Y|yes|YES) ;; *) echo 'Cancelled. No packages changed.'; exit 0;; esac
sudo -v
if (( ${#packages[@]} )) || "$toolkit"; then
  sudo apt-get update
  sudo apt-get install --no-remove -y "${packages[@]}"
fi
if ! "$gpu"; then sudo ubuntu-drivers install; fi
if "$toolkit"; then
  if ! apt-cache show nvidia-container-toolkit >/dev/null 2>&1; then
    temp=$(mktemp -d)
    curl --proto '=https' --fail --silent --show-error --max-time 45 https://nvidia.github.io/libnvidia-container/gpgkey -o "$temp/key"
    fingerprint=$(gpg --batch --show-keys --with-colons "$temp/key" | awk -F: '$1=="pub"{pub=1} $1=="fpr"&&pub{print $10;pub=0}')
    [[ "$fingerprint" == C95B321B61E88C1809C4F759DDCAE044F796ECB0 ]] || { echo 'Unexpected NVIDIA signing key.'; exit 1; }
    gpg --batch --dearmor -o "$temp/key.gpg" "$temp/key"
    echo 'deb [signed-by=/usr/share/keyrings/soapbox-nvidia-container.gpg] https://nvidia.github.io/libnvidia-container/stable/deb/amd64 /' >"$temp/toolkit.list"
    sudo install -m 0644 "$temp/key.gpg" /usr/share/keyrings/soapbox-nvidia-container.gpg
    sudo install -m 0644 "$temp/toolkit.list" /etc/apt/sources.list.d/soapbox-nvidia-container.list
    sudo apt-get update
  fi
  sudo apt-get install --no-remove -y nvidia-container-toolkit
fi
if ! sudo docker info --format '{{if index .Runtimes "nvidia"}}yes{{end}}' 2>/dev/null | grep -qx yes; then
  sudo nvidia-ctk runtime configure --runtime=docker
  sudo service docker restart
fi
if ! docker info >/dev/null 2>&1; then
  echo 'Docker is installed. Ask your administrator for Docker access. Sign in again after access changes.'
  exit 1
fi
echo 'Check again in Compute after any required reboot. GPU verification runs when you enable hosting.'
