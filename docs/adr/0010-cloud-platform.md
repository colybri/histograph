# 0010. Cloud platform

- **Status:** pending
- **Date:** 2026-12-27

No platform has been chosen. This document holds the comparison so far. Merging it does not accept any option.

## Context

Histograph needs the cheapest platform that can run its components. Those components are not final yet, so the choice waits until the technology for each one has been selected.

Whatever the platform, two things are known. Outbound traffic is what makes a map site expensive as it grows, so it matters more than the server price. And one person maintains the project, so the hours each option needs count too.

## What must be settled first

| Open question | Why it affects the choice |
| --- | --- |
| API and worker runtimes, and their real memory use | Decides the server size, or whether a serverless option fits |
| Database, extensions and size | Not every managed service offers the same extensions or versions |
| How tiles and relief are served | Decides whether a function is needed and which cache limits apply |
| Static site or server-side rendering | Decides whether the site needs a server at all |
| Size of 3D models and other media | Drives storage and outbound traffic |

## Criteria

1. Monthly cost at launch and after growth, using the [cost model](../costs/README.md).
2. Runs every selected component without workarounds.
3. Cost stays predictable during a traffic spike.
4. Maintenance hours for one person.
5. How hard it is to leave.
6. It can be ordered today.

## Candidates

Monthly cost with 21% VAT, using the current assumptions and prices read on 2026-12-27. The figures assume the proposed architecture and will change with it.

| Candidate | Launch, 10,000 sessions | Growth, 200,000 sessions | To keep in mind |
| --- | ---: | ---: | --- |
| Oracle Always Free + Cloudflare | €1.68 | €13.83 | Oracle halved the free plan in 2026 and may reclaim idle servers |
| OVHcloud VPS + Cloudflare | €7.11 | €24.10 | One self-managed server |
| Hetzner + Cloudflare | €9.53 | €27.13 | The cheap plans (CX23 and CAX11) are listed as unavailable |
| Neon + Cloud Run + Cloudflare | €14.95 | €66.45 | No server to maintain. €1.16 during development |
| Google Cloud | €20.59 | €148.94 | Charges for outbound traffic |
| Azure | €23.57 | €148.59 | Charges for outbound traffic |
| AWS | €29.53 | €168.20 | Charges for outbound traffic above 1 TB |
| Supabase + Cloud Run + Cloudflare | €30.45 | €52.94 | The paid plan starts at USD 25 |
| Fly.io + Cloudflare | €54.13 | €69.55 | The managed database costs USD 38 |

## Until the decision is made

- Nothing is ordered. Development runs locally in containers.
- Components depend on standards rather than on a provider: container images, PostgreSQL and S3-compatible storage.
- The [deployment diagram](../architecture/deployment.md) names roles, not providers.

## Closing this decision

Once the questions above are answered, update the cost model, check the prices again and replace this document's status with the chosen option and its reasons.

## Sources

- OVHcloud: [official "from" prices](https://www.ovhcloud.com/en-ie/vps/), [monthly and 12-month prices](https://www.vpnsmith.com/en/blog/contabo-vs-hetzner-vs-ovh-vps-vpn-2026). The monthly price comes from third parties.
- Hetzner: [prices](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/), [availability](https://www.hetzner.com/cloud/cost-optimized)
- Oracle: [limits and idle servers](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm), [2026 reduction](https://www.infoq.com/news/2026/07/oracle-cloud-free-tier-limits/)
- Cloudflare: [R2](https://developers.cloudflare.com/r2/pricing/), [Workers](https://developers.cloudflare.com/workers/platform/pricing/)
- Every other price is in the Prices sheet of the model, with its link and date.
