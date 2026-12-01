"""8-archetype Turkish-verified comic font resolver combining visual style & LLM hints."""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from PIL import ImageFont

from wbtoon_ai.schemas import TextStyleAttributes

TURKISH_SAMPLE_CHARS = "ğĞüÜşŞıİöÖçÇ"

_FONTS_DIR = Path(__file__).resolve().parent.parent / "fonts"

_ARCHETYPE_PREFERENCES: dict[str, tuple[str, ...]] = {
    "dialogue_sans": ("BalsamiqSans-Regular.ttf", "Nunito-Bold.ttf", "segoeui.ttf", "DejaVuSans.ttf"),
    "shout_action": ("BalsamiqSans-Bold.ttf", "Rubik-Black.ttf", "segoeuib.ttf", "DejaVuSans-Bold.ttf"),
    "thought_italic": ("Nunito-Italic.ttf", "Caveat-Bold.ttf", "segoeuii.ttf", "DejaVuSans-Oblique.ttf"),
    "handwritten_casual": ("PatrickHand-Regular.ttf", "Caveat-Bold.ttf", "ShantellSans-Medium.ttf", "segoeui.ttf"),
    "narration_serif": ("CrimsonPro-SemiBold.ttf", "georgia.ttf", "DejaVuSerif.ttf"),
    "system_ui": ("ChakraPetch-SemiBold.ttf", "ChakraPetch-Bold.ttf", "consola.ttf", "DejaVuSansMono.ttf"),
    "horror_demonic": ("Underdog-Regular.ttf", "Rubik-Black.ttf", "BalsamiqSans-Bold.ttf"),
    "sfx_brush": ("ShantellSans-Medium.ttf", "Rubik-Black.ttf", "Caveat-Bold.ttf"),
}

_HINT_TO_ARCHETYPE: dict[str, str] = {
    "normal": "dialogue_sans",
    "dialogue": "dialogue_sans",
    "shout": "shout_action",
    "scream": "shout_action",
    "whisper": "thought_italic",
    "thought": "thought_italic",
    "system": "system_ui",
    "status": "system_ui",
    "narration": "narration_serif",
    "handwritten": "handwritten_casual",
    "demonic": "horror_demonic",
    "horror": "horror_demonic",
    "sfx": "sfx_brush",
}

_SYSTEM_FONT_ROOTS = (
    Path("C:/Windows/Fonts"),
    Path("/usr/share/fonts/truetype/dejavu"),
    Path("/usr/share/fonts/truetype/liberation"),
    Path("/usr/share/fonts/truetype/noto"),
)


@dataclass(frozen=True)
class ResolvedFontChoice:
    """Resolved Turkish-safe font file and synthetic bold/italic hints."""

    archetype: str
    font_path: Path | None
    synthetic_bold: bool
    synthetic_italic: bool


@lru_cache(maxsize=64)
def font_supports_turkish(font_path: str) -> bool:
    """Return True if the font file contains distinct glyphs for all Turkish characters."""
    try:
        font = ImageFont.truetype(font_path, 20)
        missing = bytes(font.getmask("\ufffe"))
        return all(bytes(font.getmask(ch)) and bytes(font.getmask(ch)) != missing for ch in TURKISH_SAMPLE_CHARS)
    except OSError:
        return False


def _locate_font_file(filename: str) -> Path | None:
    bundled = _FONTS_DIR / filename
    if bundled.is_file() and font_supports_turkish(str(bundled)):
        return bundled
    for root in _SYSTEM_FONT_ROOTS:
        candidate = root / filename
        if candidate.is_file() and font_supports_turkish(str(candidate)):
            return candidate
    return None


class FontMatcher:
    """Maps visual style attributes + optional LLM style_hint to verified Turkish comic fonts."""

    def __init__(self, custom_font_path: Path | None = None) -> None:
        self.custom_font_path = custom_font_path

    def resolve(
        self,
        style: TextStyleAttributes,
        style_hint: str | None = None,
    ) -> ResolvedFontChoice:
        archetype = style.style_archetype or "dialogue_sans"
        if style_hint:
            mapped = _HINT_TO_ARCHETYPE.get(style_hint.strip().lower())
            if mapped:
                archetype = mapped

        if style.font_weight in ("bold", "black") and archetype == "dialogue_sans":
            archetype = "shout_action"
        if style.font_weight in ("bold", "black") and archetype == "system_ui":
            prefs = ("ChakraPetch-Bold.ttf", *_ARCHETYPE_PREFERENCES["system_ui"])
        else:
            prefs = _ARCHETYPE_PREFERENCES.get(archetype, _ARCHETYPE_PREFERENCES["dialogue_sans"])

        if self.custom_font_path and self.custom_font_path.is_file() and font_supports_turkish(str(self.custom_font_path)):
            chosen_path: Path | None = self.custom_font_path
        else:
            chosen_path = None
            for fname in prefs:
                chosen_path = _locate_font_file(fname)
                if chosen_path is not None:
                    break
            if chosen_path is None:
                for fallback in ("BalsamiqSans-Regular.ttf", "segoeui.ttf", "arial.ttf", "DejaVuSans.ttf"):
                    chosen_path = _locate_font_file(fallback)
                    if chosen_path is not None:
                        break

        name_lower = chosen_path.name.lower() if chosen_path else ""
        has_native_bold = any(tag in name_lower for tag in ("bold", "black", "semibold", "segoeuib"))
        has_native_italic = any(tag in name_lower for tag in ("italic", "oblique", "segoeuii"))

        return ResolvedFontChoice(
            archetype=archetype,
            font_path=chosen_path,
            synthetic_bold=style.font_weight in ("bold", "black") and not has_native_bold,
            synthetic_italic=style.is_italic and not has_native_italic,
        )
