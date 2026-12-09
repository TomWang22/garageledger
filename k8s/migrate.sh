#!/bin/sh
set -eu
: "${GL_KUBE_CONTEXT:?Set GL_KUBE_CONTEXT to your Colima context}"
cd "$(dirname "$0")/.."
kubectl --context "$GL_KUBE_CONTEXT" -n garageledger rollout status statefulset/postgres --timeout=120s
kubectl --context "$GL_KUBE_CONTEXT" -n garageledger exec -i postgres-0 -- psql -v ON_ERROR_STOP=1 -U garageledger -d garageledger < db/001.sql
