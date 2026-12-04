# Cerin Fly Machines Box Image

Container image for managed Cerin Cloud Computers running on [Fly Machines](https://fly.io/docs/machines/).

## Build & Publish

```bash
docker buildx build --platform linux/amd64 \
  -t ghcr.io/thenewbinary/cerin-fly-box:latest \
  --push \
  apps/runtime/fly-box
```

## Backend Configuration

Set these environment variables on `cerin-backend`:

```env
BOX_PROVIDER=fly
FLY_API_TOKEN=<fly-deploy-token>
FLY_BOX_APP=cerin-boxes
FLY_BOX_IMAGE=ghcr.io/thenewbinary/cerin-fly-box:latest
FLY_BOX_REGION=iad
```

Create the target Fly app once (no services/ports needed — the box dials outbound to `CERIN_API_URL`):

```bash
fly apps create cerin-boxes
```

## Runtime Lifecycle

1. `createFlyBox()` issues a one-time `CERIN_JOIN_TOKEN` and starts a Fly Machine with `CERIN_API_URL` and `CERIN_JOIN_TOKEN`.
2. `entrypoint.sh` launches `cerin agent` under `tini`, redeeming the join token and persisting `device-credential.json` inside `CERIN_AGENT_HOME`.
3. On Fly suspend/resume, `entrypoint.sh` detects `device-credential.json`, unsets `CERIN_JOIN_TOKEN`, and reconnects cleanly as the same device.
