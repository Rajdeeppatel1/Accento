"""Sarvam AI SDK wrapper for BoliAI.

Reads SARVAM_API_KEY strictly from the environment (loaded from backend/.env).
Never logs, prints, or returns the API key.
"""

from collections import OrderedDict
import hashlib
import io
import json
import os
import re
from typing import Any, Iterator

from sarvamai import SarvamAI
import httpx

from prompts import (
    build_live_call_system_prompt,
    build_style_system_prompt,
    build_style_user_message,
)

MAX_TTS_CACHE_ITEMS = 128
FLUENT_PACE_OFFSET = 0.20
MIN_FLUENT_PACE = 1.10
MAX_FLUENT_TEMPERATURE = 0.72

# bulbul:v4-flash persona IDs follow <name>_<lang>_<style>
DEFAULT_SPEAKERS = {
    "hi-IN": "kavya_hi_conversational",
    "mr-IN": "shubh_enhi_ads",
}

GENDER_SPEAKERS = {
    "hi-IN": {
        "female": "roopa_hi_conversational",
        "male": "tarun_hi_conversational",
    },
    "mr-IN": {
        "female": "ishita_mr_conversational",
        "male": "nilesh_mr_conversation",
    },
}

# Recording-inspired voice presets users can choose via "Change Voice"
VOICE_PRESETS = {
    "bundeli-didi": {
        "label": "Bundelkhandi Didi (Female Storytelling)",
        "speaker": "roopa_hi_conversational",
        "pitch": 0.04,
        "pace": 0.95,
        "temperature": 0.92,
    },
    "bundeli-bhaiya": {
        "label": "Bundelkhandi Bhaiya (Male Conversational)",
        "speaker": "tarun_hi_conversational",
        "pitch": -0.05,
        "pace": 0.95,
        "temperature": 0.92,
    },
    "bhopali-bhaijaan": {
        "label": "Bhopali Bhaijaan (Deep Sukoon Style)",
        "speaker": "ratan_hi_latenight_warm",
        "pitch": -0.16,
        "pace": 0.90,
        "temperature": 0.92,
    },
    "kmkda-bhopal": {
        "label": "Kmkda Bhopali (13s Fast Street Tone)",
        "speaker": "rehan_hi_social",
        "pitch": 0.08,
        "pace": 1.03,
        "temperature": 0.72,
    },
    "indori-bhaiya": {
        "label": "Indori / Malwi Bhaiya (Cheerful Male)",
        "speaker": "aditya_hi_conversational",
        "pitch": -0.05,
        "pace": 0.97,
        "temperature": 0.85,
    },
    "bagheli-yaar": {
        "label": "Bagheli / Rewa Storyteller (Lively Male)",
        "speaker": "chirag_hi_social",
        "pitch": 0.02,
        "pace": 0.98,
        "temperature": 0.92,
    },
    "lucknowi-nawabi": {
        "label": "Lucknowi Tehzeeb (Polite Nawabi)",
        "speaker": "kabir_hi_conversational",
        "pitch": -0.08,
        "pace": 0.92,
        "temperature": 0.80,
    },
    "kanpuriya-guru": {
        "label": "Kanpuriya Guru (Sharp Street Male)",
        "speaker": "vaibhav_hi_social",
        "pitch": 0.04,
        "pace": 1.02,
        "temperature": 0.90,
    },
    "banarasi-guru": {
        "label": "Banarasi Guru (Warm Ghat Style)",
        "speaker": "rehan_hi_social",
        "pitch": -0.06,
        "pace": 0.94,
        "temperature": 0.88,
    },
    "bhojpuri-local": {
        "label": "Bhojpuri / Patna Local (Expressive)",
        "speaker": "rahul_hi_conversational",
        "pitch": 0.03,
        "pace": 0.96,
        "temperature": 0.91,
    },
    "maithili-sweet": {
        "label": "Maithili / Mithila Sweet (Female)",
        "speaker": "simran_hi_conversation",
        "pitch": 0.04,
        "pace": 0.95,
        "temperature": 0.88,
    },
    "haryanvi-tau": {
        "label": "Haryanvi Desi (Bold Earthy Male)",
        "speaker": "ashok_hi_character",
        "pitch": -0.08,
        "pace": 0.98,
        "temperature": 0.92,
    },
    "punjabi-paaji": {
        "label": "Punjabi Paaji (Energetic North)",
        "speaker": "sunny_hi_reels",
        "pitch": 0.04,
        "pace": 1.01,
        "temperature": 0.90,
    },
    "mumbaiya-bhidu": {
        "label": "Mumbaiya Bhidu (Crisp Street Style)",
        "speaker": "mukul_hi_ads",
        "pitch": 0.05,
        "pace": 1.05,
        "temperature": 0.88,
    },
    "braj-local": {
        "label": "Braj / Chambal Local (Friendly Male)",
        "speaker": "amit_hi_conversational",
        "pitch": -0.03,
        "pace": 0.96,
        "temperature": 0.90,
    },
    "lively-female": {
        "label": "Lively Didi (Expressive Female)",
        "speaker": "ritu_hi_social_lively",
        "pitch": 0.05,
        "pace": 0.98,
        "temperature": 0.92,
    },
    "desi-dada": {
        "label": "Desi Dada (Character Storytelling)",
        "speaker": "ashok_hi_character",
        "pitch": -0.12,
        "pace": 0.92,
        "temperature": 0.94,
    },
    "youth-male": {
        "label": "Upbeat Youth (Energetic Male)",
        "speaker": "sunny_hi_reels",
        "pitch": 0.04,
        "pace": 1.03,
        "temperature": 0.90,
    },
    "soft-female": {
        "label": "Soft Female (Calm Conversational)",
        "speaker": "kavya_hi_conversational",
        "pitch": 0.02,
        "pace": 0.97,
        "temperature": 0.85,
    },
    "warm-male": {
        "label": "Warm Male (Calm Conversational)",
        "speaker": "aditya_hi_conversational",
        "pitch": -0.05,
        "pace": 0.97,
        "temperature": 0.85,
    },
    "marathi-female": {
        "label": "Marathi Local (Female)",
        "speaker": "ishita_mr_conversational",
        "pitch": 0.02,
        "pace": 0.97,
        "temperature": 0.88,
    },
    "marathi-male": {
        "label": "Marathi Local (Male)",
        "speaker": "nilesh_mr_conversation",
        "pitch": -0.05,
        "pace": 0.96,
        "temperature": 0.88,
    },
}

# City-specific expressive voice profiles (pitch, pace, temperature tuned per region)
CITY_VOICE_PROFILES = {
    "sagar": {
        "speaker": "roopa_hi_conversational",
        "pitch": 0.04,
        "pace": 0.95,
        "temperature": 0.92,
    },
    "rewa": {
        "speaker": "chirag_hi_social",
        "pitch": 0.02,
        "pace": 0.96,
        "temperature": 0.92,
    },
    "satna": {
        "speaker": "chirag_hi_social",
        "pitch": 0.01,
        "pace": 0.96,
        "temperature": 0.92,
    },
    "chhatarpur": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.04,
        "pace": 0.95,
        "temperature": 0.92,
    },
    "tikamgarh": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.04,
        "pace": 0.94,
        "temperature": 0.92,
    },
    "damoh": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.03,
        "pace": 0.95,
        "temperature": 0.91,
    },
    "satna": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.01,
        "pace": 0.96,
        "temperature": 0.92,
    },
    "sidhi": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.05,
        "pace": 0.93,
        "temperature": 0.90,
    },
    "ujjain": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.06,
        "pace": 0.95,
        "temperature": 0.88,
    },
    "dewas": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.04,
        "pace": 0.96,
        "temperature": 0.88,
    },
    "ratlam": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.02,
        "pace": 0.98,
        "temperature": 0.88,
    },
    "khargone": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.05,
        "pace": 0.95,
        "temperature": 0.90,
    },
    "khandwa": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.06,
        "pace": 0.94,
        "temperature": 0.90,
    },
    "barwani": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.02,
        "pace": 0.95,
        "temperature": 0.90,
    },
    "gwalior": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.06,
        "pace": 0.97,
        "temperature": 0.90,
    },
    "bhind": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.09,
        "pace": 0.96,
        "temperature": 0.92,
    },
    "ayodhya": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.04,
        "pace": 0.93,
        "temperature": 0.88,
    },
    "sultanpur": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.05,
        "pace": 0.92,
        "temperature": 0.88,
    },
    "raebareli": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.02,
        "pace": 0.93,
        "temperature": 0.88,
    },
    "sitapur": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.04,
        "pace": 0.94,
        "temperature": 0.88,
    },
    "mathura": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.04,
        "pace": 0.94,
        "temperature": 0.90,
    },
    "agra": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.02,
        "pace": 0.98,
        "temperature": 0.90,
    },
    "aligarh": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.03,
        "pace": 0.97,
        "temperature": 0.88,
    },
    "gorakhpur": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.03,
        "pace": 0.96,
        "temperature": 0.92,
    },
    "ballia": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.04,
        "pace": 0.95,
        "temperature": 0.92,
    },
    "azamgarh": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.02,
        "pace": 0.95,
        "temperature": 0.90,
    },
    "jhansi": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.04,
        "pace": 0.95,
        "temperature": 0.92,
    },
    "lalitpur": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.04,
        "pace": 0.94,
        "temperature": 0.92,
    },
    "jalaun": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.03,
        "pace": 0.95,
        "temperature": 0.90,
    },
    "kannauj": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.03,
        "pace": 0.95,
        "temperature": 0.88,
    },
    "farrukhabad": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.02,
        "pace": 0.96,
        "temperature": 0.88,
    },
    "etawah": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.04,
        "pace": 0.97,
        "temperature": 0.90,
    },
    "meerut": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.06,
        "pace": 1.01,
        "temperature": 0.90,
    },
    "muzaffarnagar": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.08,
        "pace": 0.99,
        "temperature": 0.92,
    },
    "saharanpur": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.05,
        "pace": 0.99,
        "temperature": 0.90,
    },
    "sonbhadra": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.03,
        "pace": 0.94,
        "temperature": 0.90,
    },
    "buxar": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.03,
        "pace": 0.95,
        "temperature": 0.91,
    },
    "rohtas": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.02,
        "pace": 0.96,
        "temperature": 0.91,
    },
    "saran": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.03,
        "pace": 0.95,
        "temperature": 0.91,
    },
    "siwan": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.04,
        "pace": 0.96,
        "temperature": 0.92,
    },
    "champaran": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.02,
        "pace": 0.94,
        "temperature": 0.90,
    },
    "darbhanga": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.05,
        "pace": 0.93,
        "temperature": 0.90,
    },
    "madhubani": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.04,
        "pace": 0.92,
        "temperature": 0.90,
    },
    "samastipur": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.01,
        "pace": 0.94,
        "temperature": 0.90,
    },
    "supaul": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.03,
        "pace": 0.93,
        "temperature": 0.89,
    },
    "gaya": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.02,
        "pace": 0.95,
        "temperature": 0.90,
    },
    "nalanda": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.0,
        "pace": 0.95,
        "temperature": 0.90,
    },
    "nawada": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.03,
        "pace": 0.94,
        "temperature": 0.90,
    },
    "bhagalpur": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.03,
        "pace": 0.95,
        "temperature": 0.90,
    },
    "banka": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.02,
        "pace": 0.94,
        "temperature": 0.89,
    },
    "munger": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.01,
        "pace": 0.96,
        "temperature": 0.90,
    },
    "muzaffarpur": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.02,
        "pace": 0.95,
        "temperature": 0.90,
    },
    "vaishali": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.01,
        "pace": 0.94,
        "temperature": 0.90,
    },
    "sitamarhi": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.03,
        "pace": 0.94,
        "temperature": 0.89,
    },
    "kishanganj": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.04,
        "pace": 0.93,
        "temperature": 0.89,
    },
    "purnia": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.02,
        "pace": 0.95,
        "temperature": 0.90,
    },
    "jind": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.09,
        "pace": 0.97,
        "temperature": 0.92,
    },
    "sonipat": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.07,
        "pace": 0.99,
        "temperature": 0.92,
    },
    "hisar": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.08,
        "pace": 0.97,
        "temperature": 0.91,
    },
    "sirsa": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.04,
        "pace": 0.97,
        "temperature": 0.90,
    },
    "fatehabad": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.06,
        "pace": 0.96,
        "temperature": 0.90,
    },
    "rewari": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.06,
        "pace": 0.97,
        "temperature": 0.91,
    },
    "mahendragarh": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.08,
        "pace": 0.96,
        "temperature": 0.91,
    },
    "nuh": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.06,
        "pace": 0.96,
        "temperature": 0.91,
    },
    "palwal": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.03,
        "pace": 0.96,
        "temperature": 0.90,
    },
    "faridabad": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.02,
        "pace": 1.00,
        "temperature": 0.89,
    },
    "ambala": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.01,
        "pace": 0.99,
        "temperature": 0.90,
    },
    "panchkula": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.04,
        "pace": 0.99,
        "temperature": 0.90,
    },
    "kurukshetra": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.0,
        "pace": 0.98,
        "temperature": 0.90,
    },
    "pune": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.02,
        "pace": 0.98,
        "temperature": 0.85,
    },
    "amravati": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.04,
        "pace": 0.96,
        "temperature": 0.90,
    },
    "akola": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.05,
        "pace": 0.95,
        "temperature": 0.90,
    },
    "yavatmal": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.05,
        "pace": 0.94,
        "temperature": 0.90,
    },
    "nagpur": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.0,
        "pace": 1.00,
        "temperature": 0.91,
    },
    "chhatrapati-sambhajinagar": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.03,
        "pace": 0.95,
        "temperature": 0.89,
    },
    "beed": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.04,
        "pace": 0.95,
        "temperature": 0.89,
    },
    "latur": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.02,
        "pace": 0.96,
        "temperature": 0.89,
    },
    "nanded": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.03,
        "pace": 0.95,
        "temperature": 0.89,
    },
    "dhule": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.02,
        "pace": 0.96,
        "temperature": 0.90,
    },
    "jalgaon": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.01,
        "pace": 0.97,
        "temperature": 0.90,
    },
    "nandurbar": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.02,
        "pace": 0.95,
        "temperature": 0.89,
    },
    "sindhudurg": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.05,
        "pace": 0.94,
        "temperature": 0.91,
    },
    "raigad": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.02,
        "pace": 0.96,
        "temperature": 0.90,
    },
    "thane": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.01,
        "pace": 1.00,
        "temperature": 0.89,
    },
    "kolhapur": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.07,
        "pace": 0.97,
        "temperature": 0.92,
    },
    "bhopal": {
        "speaker": "ratan_hi_latenight_warm",
        "pitch": -0.16,
        "pace": 0.90,
        "temperature": 0.92,
    },
    "indore": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.05,
        "pace": 0.97,
        "temperature": 0.85,
    },
    "lucknow": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.08,
        "pace": 0.90,
        "temperature": 0.80,
    },
    "kanpur": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.04,
        "pace": 1.02,
        "temperature": 0.90,
    },
    "varanasi": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.06,
        "pace": 0.92,
        "temperature": 0.88,
    },
    "patna": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.02,
        "pace": 0.96,
        "temperature": 0.90,
    },
    "bhojpur": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.04,
        "pace": 0.95,
        "temperature": 0.92,
    },
    "mumbai": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.05,
        "pace": 1.05,
        "temperature": 0.88,
    },
    "delhi": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.03,
        "pace": 1.03,
        "temperature": 0.88,
    },
    "rohtak": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.08,
        "pace": 0.98,
        "temperature": 0.92,
    },
    "amritsar": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.04,
        "pace": 1.01,
        "temperature": 0.92,
    },
    "ludhiana": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.02,
        "pace": 1.00,
        "temperature": 0.91,
    },
    "chandigarh": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.01,
        "pace": 1.00,
        "temperature": 0.89,
    },
    "gurugram": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.02,
        "pace": 1.02,
        "temperature": 0.90,
    },
    "raipur": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.01,
        "pace": 0.96,
        "temperature": 0.90,
    },
    "ranchi": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.01,
        "pace": 0.96,
        "temperature": 0.90,
    },
    "jaipur": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.03,
        "pace": 0.96,
        "temperature": 0.90,
    },
    "jodhpur": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.06,
        "pace": 0.94,
        "temperature": 0.91,
    },
    "shimla": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.03,
        "pace": 0.95,
        "temperature": 0.88,
    },
    "dehradun": {
        "speaker": "aditya_hi_conversational",
        "pitch": -0.02,
        "pace": 0.96,
        "temperature": 0.88,
    },
    "srinagar": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.02,
        "pace": 0.94,
        "temperature": 0.88,
    },
    "jammu": {
        "speaker": "aditya_hi_conversational",
        "pitch": 0.01,
        "pace": 0.98,
        "temperature": 0.90,
    },
    "leh": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.02,
        "pace": 0.93,
        "temperature": 0.86,
    },
    "itanagar": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.02,
        "pace": 0.95,
        "temperature": 0.88,
    },
    "gangtok": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.03,
        "pace": 0.94,
        "temperature": 0.88,
    },
    "sri-vijaya-puram": {
        "speaker": "kavya_hi_conversational",
        "pitch": 0.01,
        "pace": 0.96,
        "temperature": 0.87,
    },
    "panaji": {
        "speaker": "ishita_mr_conversational",
        "pitch": 0.02,
        "pace": 0.94,
        "temperature": 0.88,
    },
    "visakhapatnam": {
        "pitch": 0.01,
        "pace": 0.97,
        "temperature": 0.88,
    },
    "vijayawada": {
        "pitch": 0.0,
        "pace": 0.98,
        "temperature": 0.89,
    },
    "hyderabad": {
        "pitch": 0.02,
        "pace": 1.00,
        "temperature": 0.90,
    },
    "chennai": {
        "pitch": 0.02,
        "pace": 1.00,
        "temperature": 0.90,
    },
    "madurai": {
        "pitch": 0.0,
        "pace": 0.96,
        "temperature": 0.89,
    },
    "puducherry": {
        "pitch": 0.02,
        "pace": 0.95,
        "temperature": 0.88,
    },
    "bengaluru": {
        "pitch": 0.01,
        "pace": 0.98,
        "temperature": 0.89,
    },
    "mysuru": {
        "pitch": 0.02,
        "pace": 0.95,
        "temperature": 0.88,
    },
    "thiruvananthapuram": {
        "pitch": 0.01,
        "pace": 0.95,
        "temperature": 0.88,
    },
    "kochi": {
        "pitch": 0.02,
        "pace": 0.98,
        "temperature": 0.90,
    },
    "kavaratti": {
        "pitch": 0.01,
        "pace": 0.94,
        "temperature": 0.87,
    },
    "kolkata": {
        "pitch": 0.02,
        "pace": 0.96,
        "temperature": 0.89,
    },
    "agartala": {
        "pitch": 0.02,
        "pace": 0.95,
        "temperature": 0.88,
    },
    "ahmedabad": {
        "pitch": 0.02,
        "pace": 0.98,
        "temperature": 0.89,
    },
    "surat": {
        "pitch": 0.03,
        "pace": 1.00,
        "temperature": 0.90,
    },
    "daman": {
        "pitch": 0.01,
        "pace": 0.95,
        "temperature": 0.88,
    },
    "bhubaneswar": {
        "pitch": 0.01,
        "pace": 0.96,
        "temperature": 0.88,
    },
    "guwahati": {
        "pitch": 0.01,
        "pace": 0.96,
        "temperature": 0.88,
    },
    "imphal": {
        "pitch": 0.02,
        "pace": 0.95,
        "temperature": 0.88,
    },
    "shillong": {
        "pitch": 0.02,
        "pace": 0.96,
        "temperature": 0.88,
    },
    "aizawl": {
        "pitch": 0.01,
        "pace": 0.95,
        "temperature": 0.87,
    },
    "kohima": {
        "pitch": 0.01,
        "pace": 0.96,
        "temperature": 0.88,
    },
}


class SarvamServiceError(Exception):
    """Safe, user-facing error raised when a Sarvam API call fails."""


class SarvamService:
    def __init__(self) -> None:
        self._client: SarvamAI | None = None
        self._tts_cache: OrderedDict[str, str] = OrderedDict()
        self._grok_auth_failed: bool = False

    def _get_client(self) -> SarvamAI:
        if self._client is None:
            api_key = os.getenv("SARVAM_API_KEY", "").strip()
            if not api_key:
                raise SarvamServiceError(
                    "SARVAM_API_KEY is not configured. Set it in backend/.env locally or in your hosting Environment Variables."
                )
            self._client = SarvamAI(api_subscription_key=api_key)
        return self._client

    def _extract_json(self, raw_text: str) -> dict[str, Any]:
        cleaned = raw_text.strip()
        fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned)
        if fence_match:
            cleaned = fence_match.group(1).strip()
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start != -1 and end != -1 and end > start:
            cleaned = cleaned[start : end + 1]
        data = json.loads(cleaned)
        if not isinstance(data, dict):
            raise ValueError("Expected JSON object.")
        if not isinstance(data.get("adapted_text"), str) or not data["adapted_text"].strip():
            raise ValueError("Missing adapted_text.")
        if not isinstance(data.get("meaning"), str):
            data["meaning"] = ""
        if not isinstance(data.get("expressions"), list):
            data["expressions"] = []
        return {
            "adapted_text": data["adapted_text"].strip(),
            "meaning": data["meaning"].strip(),
            "expressions": data["expressions"],
        }

    def _call_gemini_chat(
        self,
        system_prompt: str,
        messages: list[dict[str, str]],
        *,
        temperature: float = 0.3,
        response_mime_type: str | None = None,
    ) -> str | None:
        api_key = os.getenv("GEMINI_API_KEY", "").strip()
        if not api_key:
            return None
        model = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{model}:generateContent?key={api_key}"
        )
        contents = [
            {
                "role": "model" if msg.get("role") == "assistant" else "user",
                "parts": [{"text": msg.get("content", "")}],
            }
            for msg in messages
            if msg.get("content")
        ]
        gen_cfg: dict[str, Any] = {"temperature": temperature}
        if response_mime_type:
            gen_cfg["responseMimeType"] = response_mime_type
        payload = {
            "system_instruction": {"parts": [{"text": system_prompt}]},
            "contents": contents,
            "generationConfig": gen_cfg,
        }
        try:
            with httpx.Client(timeout=20.0) as client:
                resp = client.post(url, json=payload)
            if not resp.is_success:
                return None
            candidates = resp.json().get("candidates") or []
            if not candidates:
                return None
            parts = candidates[0].get("content", {}).get("parts") or []
            raw = "".join(p.get("text", "") for p in parts).strip()
            return raw or None
        except Exception:
            return None

    def _call_grok_chat(
        self,
        system_prompt: str,
        messages: list[dict[str, str]],
        *,
        temperature: float = 0.3,
    ) -> str | None:
        if self._grok_auth_failed:
            return None
        api_key = (os.getenv("XAI_API_KEY") or os.getenv("GROK_API_KEY") or "").strip()
        if not api_key:
            return None
        model = os.getenv("GROK_MODEL", "grok-3-mini").strip()
        full_messages = [{"role": "system", "content": system_prompt}, *messages]
        try:
            with httpx.Client(timeout=15.0) as client:
                resp = client.post(
                    "https://api.x.ai/v1/chat/completions",
                    headers={
                        "Authorization": f"Bearer {api_key}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": model,
                        "messages": full_messages,
                        "temperature": temperature,
                    },
                )
            if resp.status_code in (400, 401, 403):
                self._grok_auth_failed = True
                return None
            if not resp.is_success:
                return None
            raw = (resp.json()["choices"][0]["message"]["content"] or "").strip()
            return raw or None
        except Exception:
            return None

    def _generate_with_gemini(
        self, system_prompt: str, user_message: str
    ) -> dict[str, Any] | None:
        raw = self._call_gemini_chat(
            system_prompt,
            [{"role": "user", "content": user_message}],
            temperature=0.3,
            response_mime_type="application/json",
        )
        if not raw:
            return None
        try:
            return self._extract_json(raw)
        except Exception:
            return None

    def _generate_with_grok(
        self, system_prompt: str, user_message: str
    ) -> dict[str, Any] | None:
        raw = self._call_grok_chat(
            system_prompt,
            [{"role": "user", "content": user_message}],
            temperature=0.3,
        )
        if not raw:
            return None
        try:
            return self._extract_json(raw)
        except Exception:
            return None

    def _preprocess_city_text(self, text: str, style_id: str) -> str:
        if style_id == "bhopal":
            text = re.sub(
                r"\bmother\s*fucker\b|\bmadar\s*chod\b|मादरचोद",
                "माकड़ा",
                text,
                flags=re.IGNORECASE,
            )
            text = re.sub(
                r"\bbh?ee?n\s*chod\b|बहनचोद|भेनचोद|भेंचोद",
                "भेंकड़ा",
                text,
                flags=re.IGNORECASE,
            )
            text = re.sub(
                r"\bla+th?i\b|लाठी",
                "लट्ठ",
                text,
                flags=re.IGNORECASE,
            )
        return text

    def _postprocess_city_result(
        self, result: dict[str, Any], style_id: str
    ) -> dict[str, Any]:
        if style_id == "bhopal" and isinstance(result.get("adapted_text"), str):
            result["adapted_text"] = result["adapted_text"].replace("लाठी", "लट्ठ")
        return result

    def generate_city_style(
        self, text: str, style_id: str, style_config: dict[str, Any]
    ) -> dict[str, Any]:
        processed_text = self._preprocess_city_text(text, style_id)
        system_prompt = build_style_system_prompt(style_config)
        user_message = build_style_user_message(processed_text)

        # Offload text style generation to Gemini or Grok when configured to reduce load on Sarvam
        for provider in (self._generate_with_gemini, self._generate_with_grok):
            offloaded = provider(system_prompt, user_message)
            if offloaded is not None:
                return self._postprocess_city_result(offloaded, style_id)

        client = self._get_client()

        last_error: Exception | None = None
        for attempt in range(2):  # Validate JSON and retry once per PRD
            messages = [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_message},
            ]
            if attempt == 1:
                messages.append(
                    {
                        "role": "user",
                        "content": "Return ONLY a valid JSON object matching the required schema.",
                    }
                )
            try:
                response = client.chat.completions(
                    model="sarvam-105b-conversations",
                    messages=messages,
                    temperature=0.3,
                    max_tokens=4000,
                )
                content = response.choices[0].message.content or ""
                parsed = self._extract_json(content)
                return self._postprocess_city_result(parsed, style_id)
            except (ValueError, json.JSONDecodeError, KeyError, IndexError) as exc:
                last_error = exc
                continue
            except Exception as exc:
                raise SarvamServiceError(
                    f"City style generation failed: {type(exc).__name__}"
                ) from exc

        raise SarvamServiceError(
            "Model did not return valid JSON after retry. Please try again."
        ) from last_error

    def generate_live_call_reply(
        self,
        *,
        message: str,
        history: list[dict[str, str]],
        persona_name: str,
        talking_way: str,
        relationship: str = "friend",
        custom_note: str | None = None,
        language_code: str = "hi-IN",
        style_id: str | None = None,
        style_config: dict[str, Any] | None = None,
        is_opening: bool = False,
    ) -> dict[str, str]:
        processed_msg = (
            "The caller just dialed you and you picked up the phone. Say your natural opening hello in character."
            if is_opening
            else self._preprocess_city_text(message, style_id or "")
        )
        system_prompt = build_live_call_system_prompt(
            persona_name=persona_name,
            talking_way=talking_way,
            relationship=relationship,
            custom_note=custom_note,
            language_code=language_code,
            style_config=style_config,
            is_opening=is_opening,
        )
        chat_messages = [
            *history[-10:],
            {"role": "user", "content": processed_msg},
        ]

        def _clean_spoken_reply(raw_text: str) -> str:
            cleaned = re.sub(r"\*\*(.+?)\*\*", r"\1", raw_text)
            cleaned = re.sub(r"\*[^*]+\*", "", cleaned)
            cleaned = re.sub(r"[#*_`~]+", "", cleaned)
            cleaned = re.sub(r"\s+", " ", cleaned).strip()
            if style_id == "bhopal":
                cleaned = cleaned.replace("लाठी", "लट्ठ")
            return cleaned[:900]

        for offloader in (
            lambda: self._call_gemini_chat(system_prompt, chat_messages, temperature=0.7),
            lambda: self._call_grok_chat(system_prompt, chat_messages, temperature=0.7),
        ):
            reply = offloader()
            if reply:
                cleaned = _clean_spoken_reply(reply)
                if cleaned:
                    return {"reply_text": cleaned}

        client = self._get_client()
        try:
            response = client.chat.completions(
                model="sarvam-105b-conversations",
                messages=[{"role": "system", "content": system_prompt}, *chat_messages],
                temperature=0.7,
                max_tokens=300,
            )
            content = (response.choices[0].message.content or "").strip()
            cleaned = _clean_spoken_reply(content)
            if not cleaned:
                raise SarvamServiceError("Live call reply was empty.")
            return {"reply_text": cleaned}
        except SarvamServiceError:
            raise
        except Exception as exc:
            raise SarvamServiceError(
                f"Live call reply failed: {type(exc).__name__}"
            ) from exc

    def _cache_key(
        self,
        text: str,
        language_code: str,
        style_id: str | None,
        voice_gender: str | None = None,
        voice_id: str | None = None,
        pace: float | None = None,
    ) -> str:
        pace_key = round(float(pace), 2) if pace is not None else ""
        payload = f"v3|{language_code}|{style_id or ''}|{voice_gender or ''}|{voice_id or ''}|{pace_key}|{text.strip()}"
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()

    def _put_cache(self, key: str, audio_base64: str) -> None:
        self._tts_cache[key] = audio_base64
        self._tts_cache.move_to_end(key)
        while len(self._tts_cache) > MAX_TTS_CACHE_ITEMS:
            self._tts_cache.popitem(last=False)

    def _build_tts_kwargs(
        self,
        text: str,
        language_code: str,
        style_id: str | None,
        voice_gender: str | None,
        voice_id: str | None,
        pace: float | None = None,
    ) -> tuple[dict[str, Any], str | None]:
        preset = VOICE_PRESETS.get(voice_id or "", {})
        city_profile = CITY_VOICE_PROFILES.get(style_id or "", {})
        active_profile = preset or city_profile
        normalized_gender = (voice_gender or "").strip().lower()
        gender_speaker = GENDER_SPEAKERS.get(language_code, {}).get(normalized_gender)
        city_speaker = (
            city_profile.get("speaker")
            if language_code in ("hi-IN", "mr-IN")
            else None
        )
        speaker = (
            preset.get("speaker")
            or gender_speaker
            or city_speaker
            or DEFAULT_SPEAKERS.get(language_code)
        )
        base_pace = active_profile.get("pace", 1.0)
        if pace is not None:
            fluent_pace = round(min(2.0, max(0.5, float(pace))), 2)
        else:
            fluent_pace = round(min(2.0, max(MIN_FLUENT_PACE, base_pace + FLUENT_PACE_OFFSET)), 2)
        base_temp = active_profile.get("temperature", 0.65)
        fluent_temp = round(min(MAX_FLUENT_TEMPERATURE, max(0.01, base_temp)), 2)

        kwargs: dict[str, Any] = {
            "text": text,
            "language_code": language_code,
            "model": "bulbul:v4-flash",
            "output_audio_codec": "mp3",
            "speech_sample_rate": 24000,
            "pace": fluent_pace,
            "temperature": fluent_temp,
            "enable_preprocessing": True,
        }
        if "pitch" in active_profile:
            kwargs["pitch"] = active_profile["pitch"]
        return kwargs, speaker

    def speak_text(
        self,
        text: str,
        language_code: str = "hi-IN",
        style_id: str | None = None,
        voice_gender: str | None = None,
        voice_id: str | None = None,
        pace: float | None = None,
    ) -> dict[str, str]:
        cache_key = self._cache_key(text, language_code, style_id, voice_gender, voice_id, pace)
        if cache_key in self._tts_cache:
            self._tts_cache.move_to_end(cache_key)
            return {"audio_base64": self._tts_cache[cache_key]}

        client = self._get_client()
        base_kwargs, speaker = self._build_tts_kwargs(
            text=text,
            language_code=language_code,
            style_id=style_id,
            voice_gender=voice_gender,
            voice_id=voice_id,
            pace=pace,
        )

        def _call(use_speaker: str | None):
            kwargs = dict(base_kwargs)
            if use_speaker:
                kwargs["speaker"] = use_speaker
            return client.text_to_speech.convert(**kwargs)

        try:
            try:
                response = _call(speaker)
            except Exception:
                # Fallback to model default speaker if a persona ID is unavailable
                if speaker:
                    response = _call(None)
                else:
                    raise

            audios = getattr(response, "audios", None) or []
            if not audios:
                raise SarvamServiceError("Text-to-speech returned empty audio.")
            audio_base64 = audios[0]
            self._put_cache(cache_key, audio_base64)
            return {"audio_base64": audio_base64}
        except SarvamServiceError:
            raise
        except Exception as exc:
            raise SarvamServiceError(
                f"Speech synthesis failed: {type(exc).__name__}"
            ) from exc

    def stream_speak_text(
        self,
        text: str,
        language_code: str = "hi-IN",
        style_id: str | None = None,
        voice_gender: str | None = None,
        voice_id: str | None = None,
        pace: float | None = None,
    ) -> Iterator[bytes]:
        """Streams MP3 audio bytes from Sarvam bulbul:v4-flash at 24 kHz."""
        client = self._get_client()
        base_kwargs, speaker = self._build_tts_kwargs(
            text=text,
            language_code=language_code,
            style_id=style_id,
            voice_gender=voice_gender,
            voice_id=voice_id,
            pace=pace,
        )

        def _call_stream(use_speaker: str | None):
            kwargs = dict(base_kwargs)
            if use_speaker:
                kwargs["speaker"] = use_speaker
            return client.text_to_speech.convert_stream(**kwargs)

        try:
            try:
                stream = _call_stream(speaker)
                for chunk in stream:
                    if chunk:
                        yield chunk
            except Exception:
                if speaker:
                    stream = _call_stream(None)
                    for chunk in stream:
                        if chunk:
                            yield chunk
                else:
                    raise
        except SarvamServiceError:
            raise
        except Exception as exc:
            raise SarvamServiceError(
                f"Speech streaming failed: {type(exc).__name__}"
            ) from exc

    def transcribe_audio(
        self, audio_bytes: bytes, filename: str, language_code: str = "auto"
    ) -> dict[str, str]:
        client = self._get_client()
        safe_name = filename or "recording.webm"
        try:
            with io.BytesIO(audio_bytes) as dictate_buf:
                dictate_buf.name = safe_name
                response = client.dictate.transcribe(
                    file=(safe_name, dictate_buf),
                    language_code=language_code or "auto",
                )
            text = (getattr(response, "text", None) or getattr(response, "transcript", None) or "").strip()
            raw_transcript = (getattr(response, "transcript", None) or text).strip()
            detected = getattr(response, "language_code", None) or language_code
            return {
                "text": text,
                "transcript": raw_transcript,
                "language_code": detected,
                "engine": "dictate",
            }
        except Exception:
            # Fall back to saaras:v4 speech-to-text if Dictate is unavailable or rejects a format
            stt_lang = "unknown" if language_code == "auto" else language_code
            with io.BytesIO(audio_bytes) as stt_buf:
                stt_buf.name = safe_name
                try:
                    response = client.speech_to_text.transcribe(
                        file=stt_buf,
                        model="saaras:v4",
                        mode="transcribe",
                        language_code=stt_lang,
                    )
                    transcript = (getattr(response, "transcript", "") or "").strip()
                    return {
                        "text": transcript,
                        "transcript": transcript,
                        "language_code": getattr(response, "language_code", None) or stt_lang,
                        "engine": "saaras:v4",
                    }
                except Exception as exc:
                    raise SarvamServiceError(
                        f"Transcription failed: {type(exc).__name__}"
                    ) from exc

    def translate_text(
        self, text: str, source: str, target: str
    ) -> dict[str, str]:
        client = self._get_client()
        try:
            kwargs: dict[str, Any] = {
                "input": text,
                "source_language_code": source,
                "target_language_code": target,
                "model": "mayura:v1",
                "mode": "modern-colloquial",
            }
            if target != "en-IN":
                kwargs["output_script"] = "spoken-form-in-native"
            response = client.text.translate(**kwargs)
            translated = getattr(response, "translated_text", "") or ""
            return {"translated_text": translated.strip()}
        except Exception as exc:
            raise SarvamServiceError(
                f"Translation failed: {type(exc).__name__}"
            ) from exc


sarvam_service = SarvamService()
