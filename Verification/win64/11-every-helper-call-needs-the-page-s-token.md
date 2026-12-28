# 11 Every helper call needs the page's token

## What it does
A call without the page's token is refused.

## Cost
No assistant request is made and no pod is rented.

## How to verify
1. a call without the token was refused with 401

## Result
pass on 2026-12-28

## Evidence
No recording: the check reads the helper, nothing shows on the page.

[Back to the index](../README.md)
