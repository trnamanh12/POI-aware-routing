# Tier 2 Unseen Holdouts Suite

This directory contains external behavioral holdout scenarios and ground-truth validation trips.

## The Blindness Invariant
- **Isolation Rule:** Implementation agents (`lit-implementer`) are **STRICTLY BLOCKED** from reading or accessing files in this directory.
- **Why:** In accordance with the Lit Factory Blueprint, if an implementation agent can inspect holdout scenarios or test benchmarks, it can overfit candidate code to pass specific sample inputs while failing the broader distribution.
- **Auditor:** Executed exclusively during `S5_SKEPTICAL_EVAL` by `lit-evaluator` and automated CI pipelines.
