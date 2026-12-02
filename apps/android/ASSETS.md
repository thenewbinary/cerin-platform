# Connector image sources

All 35 bundled marks were copied byte-for-byte from the existing iOS asset catalog
in this repository. Only filenames were changed for the Android light/dark asset
lookup. No external downloads or SVG transformations were used. Existing brand
ownership and licensing remain unchanged.

Exact source files (relative to `apps/ios/cerin-ios/Assets.xcassets/Logos/`):

- `logo-aliyun-light.svg`: `logo-aliyun.imageset/aliyun.svg`
- `logo-asana-light.svg`: `logo-asana.imageset/asana.svg`
- `logo-aws-dark.svg`: `logo-aws.imageset/aws-dark.svg`
- `logo-aws-light.svg`: `logo-aws.imageset/aws.svg`
- `logo-azure-light.svg`: `logo-azure.imageset/azure.svg`
- `logo-betterstack-light.svg`: `logo-betterstack.imageset/betterstack.svg`
- `logo-cloudflare-light.svg`: `logo-cloudflare.imageset/cloudflare.svg`
- `logo-figma-light.svg`: `logo-figma.imageset/figma.svg`
- `logo-supabase-light.svg`: `logo-supabase.imageset/supabase.svg`
- `logo-gcp-light.svg`: `logo-gcp.imageset/gcp.svg`
- `logo-github-dark.svg`: `logo-github.imageset/github-dark.svg`
- `logo-github-light.svg`: `logo-github.imageset/github-light.svg`
- `logo-gitlab-light.svg`: `logo-gitlab.imageset/gitlab.svg`
- `logo-grafana-light.svg`: `logo-grafana.imageset/grafana.svg`
- `logo-hetzner-light.svg`: `logo-hetzner.imageset/hetzner.svg`
- `logo-jira-light.svg`: `logo-jira.imageset/jira.svg`
- `logo-kubernetes-light.svg`: `logo-kubernetes.imageset/kubernetes.svg`
- `logo-linear-light.svg`: `logo-linear.imageset/linear.svg`
- `logo-linode-light.png`: `logo-linode.imageset/akamai.png`
- `logo-notion-dark.svg`: `logo-notion.imageset/notion-dark.svg`
- `logo-notion-light.svg`: `logo-notion.imageset/notion-light.svg`
- `logo-plaud-light.svg`: `logo-plaud.imageset/plaud.svg`
- `logo-posthog-light.svg`: `logo-posthog.imageset/posthog.svg`
- `logo-resend-light.svg`: `logo-resend.imageset/resend.svg`
- `logo-secureframe-light.png`: `logo-secureframe.imageset/secureframe.png`
- `logo-sentry-light.svg`: `logo-sentry.imageset/sentry.svg`
- `logo-sonarqube-light.svg`: `logo-sonarqube.imageset/sonarqube.svg`
- `logo-tailscale-dark.svg`: `logo-tailscale.imageset/tailscale-dark.svg`
- `logo-tailscale-light.svg`: `logo-tailscale.imageset/tailscale-light.svg`
- `logo-tencent-light.svg`: `logo-tencent.imageset/tencent.svg`
- `logo-upstash-light.svg`: `logo-upstash.imageset/upstash.svg`
- `logo-uptime-kuma-light.svg`: `logo-uptime-kuma.imageset/uptime-kuma.svg`
- `logo-vanta-light.png`: `logo-vanta.imageset/vanta.png`
- `logo-volcengine-light.svg`: `logo-volcengine.imageset/volcengine.svg`
- `logo-zeabur-dark.svg`: `logo-zeabur.imageset/zeabur-dark-bg.svg`
- `logo-zeabur-light.svg`: `logo-zeabur.imageset/zeabur-light-bg.svg`

Huawei currently has no matching mark in that iOS catalog and retains the explicit
initials fallback. It is not represented by another provider’s logo.

# Cerin mark sources

`app/src/main/res/drawable/ic_notification.xml` (notification small icon) and
`app/src/main/res/drawable/ic_launcher_monochrome.xml` (the default themed-icon layer) use
the exact path from `apps/desktop/public/logo-dark-bg.svg`, the white Cerin master mark.
They are single-color vectors, not traces of a rendered PNG.

- `ic_notification.xml` scales the master path to about 20 × 20 dp in its 24 dp viewport,
  leaving about 2 dp of transparent padding on each side.
- `ic_launcher_monochrome.xml` uses the same transform as `ic_launcher_foreground.xml`.
  The 128-unit master canvas occupies 66 dp of the 108 dp adaptive layer, placing the mark
  inside the launcher's 66 dp safe zone.

Both `mipmap-anydpi/ic_launcher.xml` and `mipmap-anydpi/ic_launcher_round.xml` reference
`ic_launcher_monochrome.xml`.
