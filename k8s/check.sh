#!/bin/sh
set -eu
: "${GL_KUBE_CONTEXT:?Set GL_KUBE_CONTEXT to your Colima context}"
kubectl --context "$GL_KUBE_CONTEXT" get nodes
kubectl --context "$GL_KUBE_CONTEXT" get storageclass
kubectl --context "$GL_KUBE_CONTEXT" -n garageledger get pods,svc,pvc
