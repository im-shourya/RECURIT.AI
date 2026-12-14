#!/usr/bin/env bash
set -e
pip install -q -r requirements.txt
python manage.py migrate -v 0
