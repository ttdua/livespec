#!/bin/sh
read -r mark < "${0%/*}/.mark" && echo "${0##*/}" >> "$mark"
