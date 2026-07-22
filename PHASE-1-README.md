# Phase 1: Azure infrastructure and backend API skeleton

This phase starts moving Trojan from a static Netlify site toward an Azure-backed, page-aware coaching agent.

## What is included

- `azure/main.tf`: Terraform skeleton for Azure Resource Group, Log Analytics, Container Apps Environment, and a public Container App.
- `server/api.js`: Express API with health, opponent listing, scout summary, and agent endpoints.
- `server/scout-service.js`: Reads local `hoops-coach` content and calls Azure OpenAI when configured.
- `server/package.json`: Backend API dependencies and scripts.
- `.github/workflows/sync-hoops-coach.yml`: Manual workflow to checkout `hoops-coach` and upload a short-lived content artifact.
- `.env.example`: Local environment variable template.

## Local backend run

```powershell
cd server
npm install
Copy-Item ..\.env.example .\.env
npm run dev
```

Health check:

```powershell
Invoke-RestMethod http://localhost:3000/health
```

Ask the agent:

```powershell
Invoke-RestMethod http://localhost:3000/api/agent `
  -Method Post `
  -ContentType 'application/json' `
  -Body '{"prompt":"What am I looking at?","context":{"pageTitle":"Command Center","sections":[]}}'
```

## Terraform usage

```powershell
cd azure
terraform init
terraform plan
terraform apply
```

The default container image is a placeholder. Replace `container_image` with the built Trojan backend image before production deployment.

## Security notes

- Do not commit real `.env` files or API keys.
- Keep `AZURE_OPENAI_API_KEY` in Azure or GitHub/Netlify secrets only.
- Treat `hoops-coach` content as sensitive because it can include player development, practice notes, Hudl-derived material, and staff-only scouting context.
