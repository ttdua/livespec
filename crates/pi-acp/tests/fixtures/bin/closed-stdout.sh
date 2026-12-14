#!/bin/sh
# A pi whose stdout is closed but whose stdin still accepts writes.
exec >&-
exec sleep 30
