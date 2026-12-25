# OnWatch Quota for Pi

See how much quota you have left in Pi’s footer. Type `/usage` for a breakdown by account and a countdown to each reset.

This only works with my custom OnWatch script, [`t3_quota.py`](https://github.com/nreymundo/home-lab-iac/blob/master/kubernetes/apps/apps/ai/onwatch/t3_quota.py). Replace the example URL below with the script’s `/quota` endpoint.

```sh
pi install npm:@nreymundo/pi-onwatch-quota@latest
export ONWATCH_QUOTA_URL="https://example.org/quota"
```

If your endpoint requires a bearer token, set `ONWATCH_TOKEN` too.
