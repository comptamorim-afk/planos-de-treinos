import copy

from .conftest import bearer, register

DRILL = {
    "name": "Tabela", "minutes": 12, "goal": "Combinar", "how": ["Passe"], "tips": [], "material": "1 bola", "field": "area",
    "smart": "ab",
    "tactics": {"a": {"mentality": 2, "style": "pontas", "passing": "curto", "width": "aberto", "tempo": "rapido", "backs": "sobem", "counter": True,
                      "press": "alta", "line": "alta", "marking": "individual", "tackling": "agressivo", "trap": True}},
    "pieces": [
        {"k": "a", "num": 9, "skill": {"vel": 90, "ace": 80, "res": 70, "ata": 60, "mar": 50}, "team": "b", "role": "marcar", "mark": 1, "role_until": 1, "pts": [{"x": 0, "y": 15, "a": 180}, {"x": 2, "y": 10, "a": 180, "cx": 3, "cy": 12, "by": "ia"}]},
        {"k": "c", "pts": [{"x": 1, "y": 2}]},
        {"k": "w", "num": 5, "pts": [{"x": 0, "y": 9, "a": 180}]},
    ],
}


def _login(client, name="treinador1", email="coach@example.com"):
    return bearer(register(client, name, email)["access_token"])


def test_crud(client):
    h = _login(client)
    r = client.post("/api/drills", json=DRILL, headers=h)
    assert r.status_code == 201, r.text
    url = f"/api/drills/{r.json()['id']}"
    got = client.get(url, headers=h).json()
    assert got["pieces"][0]["num"] == 9 and got["pieces"][0]["team"] == "b" and got["pieces"][0]["pts"][1]["cx"] == 3 and got["pieces"][0]["pts"][1]["by"] == "ia"
    assert got["pieces"][0]["mark"] == 1 and got["pieces"][0]["role_until"] == 1 and got["pieces"][0]["role"] == "marcar"
    assert got["tactics"]["a"] == DRILL["tactics"]["a"] and got["tactics"]["b"] is None
    assert got["smart"] == "ab" and got["pieces"][0]["skill"]["mar"] == 50 and got["pieces"][1]["skill"] is None
    assert client.put(url, json={**DRILL, "name": "Nova"}, headers=h).status_code == 200
    assert [d["name"] for d in client.get("/api/drills", headers=h).json()] == ["Nova"]
    assert client.delete(url, headers=h).status_code == 204
    assert client.get(url, headers=h).status_code == 404


def test_private_to_owner(client):
    a, b = _login(client), _login(client, "outro", "outro@example.com")
    url = f"/api/drills/{client.post('/api/drills', json=DRILL, headers=a).json()['id']}"
    assert client.get(url, headers=b).status_code == 404
    assert client.put(url, json=DRILL, headers=b).status_code == 404
    assert client.delete(url, headers=b).status_code == 404
    assert client.get("/api/drills", headers=b).json() == []
    assert client.get(url).status_code == 401


def test_rejects_bad_data(client):
    h = _login(client)
    for change in ({"k": "x"}, {"num": 100}, {"mark": -1}, {"role": "voar"}, {"skill": {"vel": 100, "ace": 1, "res": 1, "ata": 1, "mar": 1}}, {"skill": {"vel": 9}}, {"pts": []}, {"pts": [{"x": 9999, "y": 0}]}):
        bad = copy.deepcopy(DRILL)
        bad["pieces"][0].update(change)
        assert client.post("/api/drills", json=bad, headers=h).status_code == 422, change
    odd = {"a": {**DRILL["tactics"]["a"], "press": "lua"}}
    assert client.post("/api/drills", json={**DRILL, "tactics": odd}, headers=h).status_code == 422
    assert client.post("/api/drills", json={**DRILL, "smart": "c"}, headers=h).status_code == 422
    assert client.post("/api/drills", json={**DRILL, "name": "  "}, headers=h).status_code == 422


def test_roles_match_the_app():
    """The roles accepted here and the ones the editor offers are two lists: they must not drift apart."""
    import re
    from pathlib import Path
    from typing import get_args

    from server.schemas import Role

    source = (Path(__file__).parents[1] / "web/src/drill/tactics.ts").read_text(encoding="utf-8")
    block = source[source.index("export type Role =") : source.index("export type Play")]
    assert set(re.findall(r'"(\w+)"', block)) == set(get_args(Role))


def test_long_drills(client):
    h = _login(client)
    long = copy.deepcopy(DRILL)
    long["pieces"][0]["pts"] = [{"x": k % 30, "y": 15, "a": 0} for k in range(400)]
    long["pieces"][0]["role_until"] = 300
    r = client.post("/api/drills", json=long, headers=h)
    assert r.status_code == 201 and len(r.json()["pieces"][0]["pts"]) == 400
    assert client.post("/api/drills", content=b"x" * (1024 * 1024 + 1), headers=h).status_code == 413
