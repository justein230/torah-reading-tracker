# macOS release: signing and notarization

The macOS DMG is built by the `electron-mac` job in [.github/workflows/electron.yml](../.github/workflows/electron.yml).
On a version tag, electron-builder signs it with a Developer ID Application certificate, notarizes it with
Apple, staples the ticket and uploads it to the GitHub Release. Other runs (manual dispatch, branches) build an
unsigned DMG and need no secrets. The settings live under `mac:` in [electron-builder.yml](../electron-builder.yml),
and the hardened-runtime entitlements in [build/entitlements.mac.plist](../build/entitlements.mac.plist).

## GitHub repo secrets

| Secret | What it is |
| --- | --- |
| `CSC_LINK` | The Developer ID Application certificate and its key as a `.p12`, base64-encoded (`base64 -w0 devid.p12`) |
| `CSC_KEY_PASSWORD` | The password you set when exporting the `.p12` |
| `APPLE_API_KEY` | Contents of the App Store Connect API key `.p8`, pasted as plain text (no base64) |
| `APPLE_API_KEY_ID` | The `XXXX` in `AuthKey_XXXX.p8` |
| `APPLE_API_ISSUER` | Issuer ID shown on App Store Connect → Users and Access → Integrations |
| `APPLE_TEAM_ID` | 10-character Team ID (developer.apple.com → Membership details) |

## Creating the certificate (no Mac needed)

Only the Account Holder can create a Developer ID certificate.

```bash
mkdir -p ~/secrets/devid && cd ~/secrets/devid    # keep this outside the repo, and back it up
openssl genrsa -out devid.key 2048
openssl req -new -key devid.key -out devid.csr \
  -subj "/emailAddress=<apple id email>/CN=<your name>/C=<country code>"
```

1. developer.apple.com → Certificates, IDs & Profiles → Certificates → **+** → Developer ID Application (default
   G2 Sub-CA profile). Upload `devid.csr` and download the `.cer`.
2. Download "Developer ID - G2" from https://www.apple.com/certificateauthority/.
3. Bundle them. `-legacy` is needed with OpenSSL 3, or macOS can't read the `.p12`.

```bash
openssl x509 -inform der -in developerID_application.cer -out devid.pem
openssl x509 -inform der -in DeveloperIDG2CA.cer -out g2.pem
openssl pkcs12 -export -legacy -inkey devid.key -in devid.pem -certfile g2.pem -out devid.p12
base64 -w0 devid.p12
```

## Verifying a release

On a Mac, with the downloaded DMG:

```bash
spctl -a -vv -t install Torah*.dmg      # expect: source=Notarized Developer ID
xcrun stapler validate Torah*.dmg
codesign -dv --verbose=4 "/Applications/Torah Reading Tracker.app"   # expect flags=runtime and your Team ID
```

## Maintenance

- A Developer ID certificate is valid for 5 years. Renew it before then and update `CSC_LINK` and `CSC_KEY_PASSWORD`.
- If `better-sqlite3` fails to load after signing, add `com.apple.security.cs.disable-library-validation` to the
  entitlements file.
