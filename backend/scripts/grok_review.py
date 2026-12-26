"""Offline helper script using Grok API for test sentences and second-pass review.

IMPORTANT:
- NOT used by the live FastAPI app or React frontend.
- Do NOT treat Grok suggestions or slang as verified — always verify with local speakers.
- Reads GROK_API_KEY strictly from backend/.env; never hardcode or print it.
"""

import argparse
import os
from pathlib import Path

from dotenv import load_dotenv
import httpx

BACKEND_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BACKEND_DIR / ".env")

GROK_API_URL = "https://api.x.ai/v1/chat/completions"
DEFAULT_MODEL = os.getenv("GROK_MODEL", "grok-2-latest")


def call_grok(system_prompt: str, user_prompt: str) -> str:
    api_key = os.getenv("GROK_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("GROK_API_KEY is missing from backend/.env.")

    payload = {
        "model": DEFAULT_MODEL,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "temperature": 0.4,
    }
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    with httpx.Client(timeout=45.0) as client:
        response = client.post(GROK_API_URL, json=payload, headers=headers)
        if not response.is_success:
            raise RuntimeError(f"Grok API returned HTTP {response.status_code}.")
        data = response.json()
        return data["choices"][0]["message"]["content"].strip()


def generate_test_sentences(count: int) -> None:
    system = (
        "You generate short, polite, everyday Hindi test sentences (under 100 chars each) "
        "for QA testing a translation and city-style app. Return numbered lines only. "
        "Avoid stereotypes or slang."
    )
    user = f"Generate {count} everyday Hindi sentences (travel, tea, directions, shopping)."
    print("[UNVERIFIED — FOR TESTING ONLY]\n")
    print(call_grok(system, user))


def review_phrase(original: str, adapted: str, label: str) -> None:
    system = (
        "You are a careful second reviewer for Indian language translations and city-style Hindi. "
        "Check if meaning is preserved, tone is respectful (no stereotypes), and flag anything unnatural. "
        "Do NOT claim any slang is verified by native speakers."
    )
    user = (
        f"Context/City/Language: {label}\n"
        f"Original: {original}\n"
        f"Candidate output: {adapted}\n\n"
        "Give brief feedback in 3 bullets: Meaning check, Respect/tone check, Concerns."
    )
    print("[UNVERIFIED SECOND REVIEW — CONFIRM WITH LOCAL SPEAKERS]\n")
    print(call_grok(system, user))


def main() -> None:
    parser = argparse.ArgumentParser(description="Offline Grok QA helper for BoliAI")
    subparsers = parser.add_subparsers(dest="mode", required=True)

    p_gen = subparsers.add_parser("test-sentences", help="Generate Hindi QA test sentences")
    p_gen.add_argument("--count", type=int, default=5)

    p_rev = subparsers.add_parser("review", help="Second-review a translation or city phrase")
    p_rev.add_argument("--original", required=True)
    p_rev.add_argument("--adapted", required=True)
    p_rev.add_argument("--label", default="Hindi/Marathi translation")

    args = parser.parse_args()
    if args.mode == "test-sentences":
        generate_test_sentences(args.count)
    elif args.mode == "review":
        review_phrase(args.original, args.adapted, args.label)


if __name__ == "__main__":
    main()
