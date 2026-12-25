# OnWatch Quota for OpenCode

See how much quota you have left in OpenCode’s sidebar and home screen footer.

This only works with my custom OnWatch script, [`t3_quota.py`](https://github.com/nreymundo/home-lab-iac/blob/master/kubernetes/apps/apps/ai/onwatch/t3_quota.py). Replace the example URL below with the script’s `/quota` endpoint.

```sh
opencode plugin add @nreymundo/opencode-onwatch-quota@latest
export ONWATCH_QUOTA_URL="https://example.org/quota"
```

If your endpoint requires a bearer token, set `ONWATCH_TOKEN` too.
