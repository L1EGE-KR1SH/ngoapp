param(
  [string]$NodeEnv = "development"
)

$env:NODE_ENV = $NodeEnv

Write-Host "Seeding Demo Mode data..."
npx ts-node-dev --respawn --transpile-only .\prisma\seed.ts

Write-Host "Seed complete."

