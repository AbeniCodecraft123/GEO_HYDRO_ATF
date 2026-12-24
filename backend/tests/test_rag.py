import hashlib
import re

import numpy as np
import pytest

from app import rag


def fake_embed(texts):
    """Bag-of-words hashing. Deterministic and offline."""
    out = np.zeros((len(texts), 128), dtype="float32")
    for i, t in enumerate(texts):
        for w in re.findall(r"[a-z]+", t.lower()):
            out[i, int(hashlib.md5(w.encode()).hexdigest(), 16) % 128] += 1
    return out


DOC = (
    "Serpentinization is a reaction between water and iron-rich ultramafic rock such as peridotite. "
    "The reaction oxidises iron and releases molecular hydrogen. It is favoured at moderate temperatures. " * 4
)
OTHER = "Gravity surveys measure small changes in the pull of the Earth and help map density contrasts. " * 6


@pytest.fixture
def built(tmp_path):
    docs, idx = tmp_path / "docs", tmp_path / "idx"
    docs.mkdir()
    (docs / "serpentinization_review.txt").write_text(DOC)
    (docs / "gravity_primer.md").write_text(OTHER)
    n = rag.build_index(embed=fake_embed, docs_dir=docs, index_dir=idx)
    assert n >= 2
    return rag.load_index(idx)


def test_answer_cites_only_passages_used(built):
    def fake_chat(system, user):
        assert "ONLY the numbered passages" in system
        assert "Passages:" in user and "Question:" in user
        return "Water reacting with ultramafic rock releases hydrogen [1]."

    out = rag.answer("How does water react with ultramafic rock to release hydrogen?",
                     embed=fake_embed, chat=fake_chat, index=built)
    assert len(out["sources"]) == 1 and out["sources"][0]["title"] == "Serpentinization review"
    assert out["sources"][0]["ref"] == 1 and out["sources"][0]["snippet"]


def test_answer_with_no_citations_has_no_sources(built):
    out = rag.answer("Who won the match?", embed=fake_embed,
                     chat=lambda s, u: "I could not find that in the approved documents.", index=built)
    assert out["sources"] == []


def test_invented_citation_numbers_are_dropped(built):
    out = rag.answer("serpentinization hydrogen", embed=fake_embed, chat=lambda s, u: "Yes [1] and [99].", index=built)
    assert [s["ref"] for s in out["sources"]] == [1]


def test_missing_index_and_empty_folder_are_clear_errors(tmp_path):
    with pytest.raises(rag.RagUnavailable):
        rag.load_index(tmp_path / "nothing")
    with pytest.raises(rag.RagUnavailable):
        rag.build_index(embed=fake_embed, docs_dir=tmp_path, index_dir=tmp_path / "i")
