#!/usr/bin/env python3
"""
Servidor local de desenvolvimento para o Brick Rifa 2 (sem dependência de Node.js).
Serve public/ e executa as rotas /api/* localmente com suporte a mock, Google Sheets,
notificações automáticas (Telegram/WhatsApp) e polling local do bot do Telegram.
"""

from datetime import datetime, timedelta, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import html
import json
import os
from pathlib import Path
import random
import re
import threading
import time
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, quote, urlparse
from urllib.request import Request, urlopen

ROOT_DIR = Path(__file__).resolve().parent.parent
PUBLIC_DIR = ROOT_DIR / "public"
BRT = timezone(timedelta(hours=-3))

PRICE_PER_NUMBER = 25
MIN_NUMBER = 1
MAX_NUMBER = 1000
EXPIRATION_HOURS = 2
DEFAULT_WHATSAPP_PHONES = ["5585985398223", "5527997317564"]
ADMIN_TELEGRAM_USERNAMES = {
    "tiag0w": "Tiago Nobre",
    "marcohygino": "Marco Antonio Hygino Barcellos",
}
DISCOVERED_ADMIN_CHAT_IDS = {}

MOCK_LOCK = threading.Lock()
MOCK_ROWS = []


def load_env_files():
    for name in (".env.local", ".env"):
        env_path = ROOT_DIR / name
        if not env_path.exists():
            continue
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip()
            if (val.startswith('"') and val.endswith('"')) or (
                val.startswith("'") and val.endswith("'")
            ):
                val = val[1:-1]
            os.environ.setdefault(key, val)


def format_num(n: int) -> str:
    return f"{n:02d}" if n < 100 else str(n)


def format_num_list(nums) -> str:
    return ", ".join(format_num(int(n)) for n in sorted(set(nums)))


def format_phone_br(digits: str) -> str:
    d = re.sub(r"\D", "", digits or "")
    if len(d) == 11:
        return f"({d[:2]}) {d[2:7]}-{d[7:]}"
    if len(d) == 10:
        return f"({d[:2]}) {d[2:6]}-{d[6:]}"
    return d


def format_brl(value: float) -> str:
    return f"R$ {value:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def use_mock_mode() -> bool:
    val = os.environ.get("USE_LOCAL_MOCK", "").strip().lower()
    if val == "true":
        return True
    if val == "false":
        return False
    return not bool(os.environ.get("GOOGLE_APPS_SCRIPT_URL", "").strip())


def call_apps_script(payload: dict) -> dict:
    url = os.environ.get("GOOGLE_APPS_SCRIPT_URL", "").strip().strip('"').strip("'")
    if not url:
        raise RuntimeError("GOOGLE_APPS_SCRIPT_URL não configurada.")
    body = json.dumps(
        {**payload, "secret": os.environ.get("APPS_SCRIPT_SECRET", "").strip()}
    ).encode("utf-8")
    req = Request(
        url,
        data=body,
        method="POST",
        headers={
            "Content-Type": "text/plain;charset=utf-8",
            "Accept": "application/json, text/plain, */*",
        },
    )
    with urlopen(req, timeout=15) as resp:
        raw = resp.read().decode("utf-8")
    return json.loads(raw)


def derive_mock_snapshot(now: datetime):
    exp_delta = timedelta(hours=EXPIRATION_HOURS)
    paid = set()
    reserved = set()
    for row in MOCK_ROWS:
        st = row["status"].lower()
        if st == "reservado" and now >= row["created_at"] + exp_delta:
            row["status"] = "expirado"
            continue
        if st == "pago":
            for n in row["numeros"]:
                paid.add(n)
                reserved.discard(n)
        elif st == "reservado":
            for n in row["numeros"]:
                if n not in paid:
                    reserved.add(n)
    return sorted(reserved), sorted(paid)


def api_get_numbers() -> dict:
    total = MAX_NUMBER - MIN_NUMBER + 1
    if use_mock_mode():
        with MOCK_LOCK:
            now = datetime.now(BRT)
            reserved, paid = derive_mock_snapshot(now)
        return {
            "ok": True,
            "reserved": reserved,
            "paid": paid,
            "counts": {
                "total": total,
                "disponiveis": total - len(reserved) - len(paid),
                "reservados": len(reserved),
                "vendidos": len(paid),
            },
            "updatedAt": datetime.now(timezone.utc).isoformat(),
        }

    res = call_apps_script(
        {
            "action": "getStatus",
            "minNumber": MIN_NUMBER,
            "maxNumber": MAX_NUMBER,
            "expirationHours": EXPIRATION_HOURS,
        }
    )
    if not res.get("ok"):
        raise RuntimeError(res.get("error") or "Erro no Apps Script.")
    reserved = res.get("reserved", [])
    paid = res.get("paid", [])
    return {
        "ok": True,
        "reserved": reserved,
        "paid": paid,
        "counts": {
            "total": total,
            "disponiveis": total - len(reserved) - len(paid),
            "reservados": len(reserved),
            "vendidos": len(paid),
        },
        "updatedAt": res.get("updatedAt") or datetime.now(timezone.utc).isoformat(),
    }


def api_list_pending() -> list:
    if use_mock_mode():
        with MOCK_LOCK:
            now = datetime.now(BRT)
            derive_mock_snapshot(now)
            out = []
            for row in reversed(MOCK_ROWS):
                if row["status"] == "reservado":
                    out.append(
                        {
                            "idReserva": row["id_reserva"],
                            "dataHoraTexto": row["data_hora_texto"],
                            "nome": row["nome"],
                            "contato": row["contato"],
                            "numeros": row["numeros"],
                            "numerosTexto": row["numeros_texto"],
                            "quantidade": row["quantidade"],
                            "valorTotal": row["valor_total"],
                            "status": "reservado",
                        }
                    )
            return out

    res = call_apps_script(
        {
            "action": "listPendingReservations",
            "minNumber": MIN_NUMBER,
            "maxNumber": MAX_NUMBER,
            "expirationHours": EXPIRATION_HOURS,
        }
    )
    if not res.get("ok"):
        raise RuntimeError(res.get("error") or "Erro ao listar pendentes.")
    return res.get("reservations", [])


def api_update_status(id_reserva: str, next_status: str) -> dict:
    norm_id = id_reserva.strip().upper()
    norm_status = next_status.strip().lower()
    if use_mock_mode():
        with MOCK_LOCK:
            now = datetime.now(BRT)
            target = None
            for row in reversed(MOCK_ROWS):
                if row["id_reserva"].upper() == norm_id:
                    target = row
                    break
            if not target:
                raise LookupError(f"Reserva {norm_id} não encontrada.")
            already = target["status"] == norm_status
            if not already:
                target["status"] = norm_status
                if norm_status == "pago" and not target["data_pagamento"]:
                    target["data_pagamento"] = now.strftime("%d/%m/%Y %H:%M:%S")
            reserved, paid = derive_mock_snapshot(now)
            return {
                "ok": True,
                "alreadyUpdated": already,
                "reservation": {
                    "idReserva": target["id_reserva"],
                    "nome": target["nome"],
                    "contato": target["contato"],
                    "numeros": target["numeros"],
                    "numerosTexto": target["numeros_texto"],
                    "quantidade": target["quantidade"],
                    "valorTotal": target["valor_total"],
                    "status": target["status"],
                    "dataPagamentoTexto": target["data_pagamento"],
                },
                "reserved": reserved,
                "paid": paid,
            }

    res = call_apps_script(
        {
            "action": "updateReservationStatus",
            "idReserva": norm_id,
            "nextStatus": norm_status,
            "minNumber": MIN_NUMBER,
            "maxNumber": MAX_NUMBER,
            "expirationHours": EXPIRATION_HOURS,
        }
    )
    if not res.get("ok"):
        raise LookupError(res.get("error") or "Erro ao atualizar reserva.")
    return res


def api_get_reservation_status(id_reserva: str) -> dict:
    norm_id = id_reserva.strip().upper()
    if use_mock_mode():
        with MOCK_LOCK:
            now = datetime.now(BRT)
            derive_mock_snapshot(now)
            for row in reversed(MOCK_ROWS):
                if row["id_reserva"].upper() == norm_id:
                    return {
                        "ok": True,
                        "idReserva": row["id_reserva"],
                        "status": row["status"],
                        "dataPagamento": row["data_pagamento"],
                    }
        raise LookupError("Reserva não encontrada.")

    res = call_apps_script(
        {
            "action": "getReservationStatus",
            "idReserva": norm_id,
            "expirationHours": EXPIRATION_HOURS,
        }
    )
    if not res.get("ok"):
        raise LookupError(res.get("error") or "Reserva não encontrada.")
    return res


def telegram_api(method: str, payload: dict) -> dict:
    token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    if not token:
        return {"ok": False, "skipped": True}
    req = Request(
        f"https://api.telegram.org/bot{token}/{method}",
        data=json.dumps(payload).encode("utf-8"),
        method="POST",
        headers={"Content-Type": "application/json"},
    )
    with urlopen(req, timeout=8) as resp:
        return json.loads(resp.read().decode("utf-8"))


def get_admin_chat_ids() -> list:
    raw = os.environ.get("TELEGRAM_ADMIN_CHAT_ID", "").strip()
    env_ids = [c.strip() for c in re.split(r"[\s,;]+", raw) if c.strip()]
    merged = list(dict.fromkeys(env_ids + list(DISCOVERED_ADMIN_CHAT_IDS.values())))
    return merged


def get_allowed_usernames() -> set:
    raw = os.environ.get("TELEGRAM_ADMIN_USERNAMES", "").strip()
    extra = {
        u.strip().lstrip("@").lower()
        for u in re.split(r"[\s,;]+", raw)
        if u.strip()
    }
    return set(ADMIN_TELEGRAM_USERNAMES.keys()) | extra


def resolve_actor_admin(from_obj: dict, chat_id: str):
    uname = str((from_obj or {}).get("username") or "").strip().lstrip("@").lower()
    allowed_ids = set(get_admin_chat_ids())
    allowed_users = get_allowed_usernames()
    authorized = (chat_id in allowed_ids) or (uname in allowed_users)
    if authorized and uname and chat_id:
        DISCOVERED_ADMIN_CHAT_IDS[uname] = chat_id
    full_name = ADMIN_TELEGRAM_USERNAMES.get(uname)
    if full_name:
        display = f"{full_name} (@{uname})" if uname else full_name
    elif uname:
        display = f"@{uname}"
    else:
        display = f"ID {chat_id}"
    return authorized, display


def get_admin_whatsapp_phones() -> list:
    raw = (
        os.environ.get("WHATSAPP_ADMIN_PHONES", "").strip()
        or os.environ.get("WHATSAPP_ADMIN_PHONE", "").strip()
    )
    if raw:
        phones = [re.sub(r"\D", "", p) for p in re.split(r"[\s,;]+", raw) if re.sub(r"\D", "", p)]
        if phones:
            return list(dict.fromkeys(phones))
    return list(DEFAULT_WHATSAPP_PHONES)


def notify_admin(reservation: dict) -> dict:
    results = {"telegram": {"sent": False}, "whatsapp": {"sent": False}}
    token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    chat_ids = get_admin_chat_ids()
    if token and chat_ids:
        tg_text = "\n".join(
            [
                "🧱 <b>Nova reserva — Rifa Solidária do Tijolo</b>",
                "",
                f"<b>ID da reserva:</b> <code>{html.escape(reservation['idReserva'])}</code>",
                f"<b>Nome:</b> {html.escape(reservation['nome'])}",
                f"<b>Contato:</b> {html.escape(format_phone_br(reservation['contato']))}",
                f"<b>Números selecionados:</b> <code>{html.escape(reservation['numerosTexto'])}</code>",
                f"<b>Quantidade:</b> {reservation['quantidade']} | <b>Valor:</b> {html.escape(format_brl(reservation['valorTotal']))}",
                f"<b>Data/hora:</b> {html.escape(reservation['dataHoraTexto'])}",
                "",
                '💡 <i>Lembrete: após conferir o Pix, altere o status para "pago" na planilha ou toque no botão abaixo via bot do Telegram.</i>',
            ]
        )
        kb = {
            "inline_keyboard": [
                [
                    {"text": "✅ Marcar como PAGO", "callback_data": f"pago:{reservation['idReserva']}"},
                    {"text": "❌ Cancelar", "callback_data": f"cancelar:{reservation['idReserva']}"},
                ],
                [{"text": "📋 Ver reservas pendentes", "callback_data": "listar_pendentes"}],
            ]
        }
        delivered = 0
        for cid in chat_ids:
            try:
                telegram_api(
                    "sendMessage",
                    {"chat_id": cid, "text": tg_text, "parse_mode": "HTML", "reply_markup": kb},
                )
                delivered += 1
            except Exception as exc:
                results["telegram"]["error"] = str(exc)
        results["telegram"]["sent"] = delivered > 0
    else:
        results["telegram"]["skipped"] = True

    provider = os.environ.get("WHATSAPP_PROVIDER", "").strip().lower()
    if not provider:
        if (
            os.environ.get("CALLMEBOT_APIKEY")
            or os.environ.get("CALLMEBOT_TARGETS")
            or os.environ.get("CALLMEBOT_APIKEY_ADM1")
            or os.environ.get("CALLMEBOT_APIKEY_ADM2")
        ):
            provider = "callmebot"
        elif (
            os.environ.get("EVOLUTION_API_URL")
            and os.environ.get("EVOLUTION_API_KEY")
            and os.environ.get("EVOLUTION_INSTANCE")
        ):
            provider = "evolution"
        elif os.environ.get("ZAPI_INSTANCE_URL") or (
            os.environ.get("ZAPI_INSTANCE_ID") and os.environ.get("ZAPI_TOKEN")
        ):
            provider = "zapi"
        elif os.environ.get("WHATSAPP_CLOUD_TOKEN") and os.environ.get("WHATSAPP_PHONE_NUMBER_ID"):
            provider = "cloud"
        elif os.environ.get("WHATSAPP_WEBHOOK_URL"):
            provider = "webhook"

    admin_phones = get_admin_whatsapp_phones()
    wa_msg = "\n".join(
        [
            "🧱 Nova reserva na Rifa Solidária do Tijolo (Brick Rifa)",
            "",
            f"ID da reserva: {reservation['idReserva']}",
            f"Nome: {reservation['nome']}",
            f"Contato: {format_phone_br(reservation['contato'])}",
            f"Números selecionados: {reservation['numerosTexto']}",
            f"Quantidade: {reservation['quantidade']} | Valor: {format_brl(reservation['valorTotal'])}",
            f"Data/hora: {reservation['dataHoraTexto']}",
            "",
            "Lembrete: após conferir o Pix, lembre-se de alterar o status na planilha ou confirmar como PAGO via bot do Telegram.",
        ]
    )

    if provider == "callmebot":
        targets = []
        raw_targets = os.environ.get("CALLMEBOT_TARGETS", "").strip()
        if raw_targets:
            for item in re.split(r"[\s,;]+", raw_targets):
                if ":" in item:
                    p, k = item.split(":", 1)
                    p = re.sub(r"\D", "", p)
                    if p and k.strip():
                        targets.append((p, k.strip()))
        if not targets:
            if os.environ.get("CALLMEBOT_APIKEY_ADM1") and len(admin_phones) >= 1:
                targets.append((admin_phones[0], os.environ["CALLMEBOT_APIKEY_ADM1"].strip()))
            if os.environ.get("CALLMEBOT_APIKEY_ADM2") and len(admin_phones) >= 2:
                targets.append((admin_phones[1], os.environ["CALLMEBOT_APIKEY_ADM2"].strip()))
        if not targets and os.environ.get("CALLMEBOT_APIKEY"):
            p = re.sub(r"\D", "", os.environ.get("CALLMEBOT_PHONE", "") or admin_phones[0])
            targets.append((p, os.environ["CALLMEBOT_APIKEY"].strip()))

        delivered = 0
        last_err = None
        for phone, apikey in targets:
            try:
                url = (
                    f"https://api.callmebot.com/whatsapp.php?phone={quote(phone)}"
                    f"&text={quote(wa_msg)}&apikey={quote(apikey)}"
                )
                with urlopen(Request(url, method="GET"), timeout=9) as resp:
                    resp_text = resp.read().decode("utf-8", errors="ignore")
                if (
                    resp_text
                    and re.search(r"(?:^|\b)(?:error|invalid|not activated|apikey is wrong)", resp_text, re.I)
                    and not re.search(r"message queued", resp_text, re.I)
                ):
                    raise RuntimeError(f"CallMeBot ({phone}): {resp_text.strip()[:140]}")
                delivered += 1
            except Exception as exc:
                last_err = str(exc)
        results["whatsapp"] = {
            "sent": delivered > 0,
            "provider": "callmebot",
            "deliveredCount": delivered,
            "totalTargets": len(targets),
            **({"error": last_err} if last_err else {}),
        }
    elif provider == "webhook" and os.environ.get("WHATSAPP_WEBHOOK_URL"):
        delivered = 0
        last_err = None
        wh_token = os.environ.get("WHATSAPP_WEBHOOK_TOKEN", "").strip()
        wh_headers = {"Content-Type": "application/json"}
        if wh_token:
            wh_headers["Authorization"] = f"Bearer {wh_token}"
        for phone in admin_phones:
            try:
                req = Request(
                    os.environ["WHATSAPP_WEBHOOK_URL"].strip(),
                    data=json.dumps(
                        {
                            "event": "reservation.created",
                            "phone": phone,
                            "message": wa_msg,
                            "reservation": reservation,
                        }
                    ).encode("utf-8"),
                    method="POST",
                    headers=wh_headers,
                )
                with urlopen(req, timeout=8):
                    pass
                delivered += 1
            except Exception as exc:
                last_err = str(exc)
        results["whatsapp"] = {
            "sent": delivered > 0,
            "provider": "webhook",
            "deliveredCount": delivered,
            "totalTargets": len(admin_phones),
            **({"error": last_err} if last_err else {}),
        }
    elif provider == "evolution":
        base_url = os.environ.get("EVOLUTION_API_URL", "").strip().rstrip("/")
        api_key = os.environ.get("EVOLUTION_API_KEY", "").strip()
        instance = os.environ.get("EVOLUTION_INSTANCE", "").strip()
        delivered = 0
        last_err = None
        for phone in admin_phones:
            try:
                req = Request(
                    f"{base_url}/message/sendText/{quote(instance)}",
                    data=json.dumps({"number": phone, "text": wa_msg}).encode("utf-8"),
                    method="POST",
                    headers={"Content-Type": "application/json", "apikey": api_key},
                )
                with urlopen(req, timeout=8):
                    pass
                delivered += 1
            except Exception as exc:
                last_err = str(exc)
        results["whatsapp"] = {
            "sent": delivered > 0,
            "provider": "evolution",
            "deliveredCount": delivered,
            "totalTargets": len(admin_phones),
            **({"error": last_err} if last_err else {}),
        }
    elif provider == "zapi":
        raw_url = os.environ.get("ZAPI_INSTANCE_URL", "").strip().rstrip("/")
        inst_id = os.environ.get("ZAPI_INSTANCE_ID", "").strip()
        ztoken = os.environ.get("ZAPI_TOKEN", "").strip()
        ctoken = os.environ.get("ZAPI_CLIENT_TOKEN", "").strip()
        endpoint = (
            f"{raw_url}/send-text"
            if raw_url
            else f"https://api.z-api.io/instances/{quote(inst_id)}/token/{quote(ztoken)}/send-text"
        )
        headers = {"Content-Type": "application/json"}
        if ctoken:
            headers["Client-Token"] = ctoken
        delivered = 0
        last_err = None
        for phone in admin_phones:
            try:
                req = Request(
                    endpoint,
                    data=json.dumps({"phone": phone, "message": wa_msg}).encode("utf-8"),
                    method="POST",
                    headers=headers,
                )
                with urlopen(req, timeout=8):
                    pass
                delivered += 1
            except Exception as exc:
                last_err = str(exc)
        results["whatsapp"] = {
            "sent": delivered > 0,
            "provider": "zapi",
            "deliveredCount": delivered,
            "totalTargets": len(admin_phones),
            **({"error": last_err} if last_err else {}),
        }
    elif provider == "cloud":
        ctoken = os.environ.get("WHATSAPP_CLOUD_TOKEN", "").strip()
        phone_id = os.environ.get("WHATSAPP_PHONE_NUMBER_ID", "").strip()
        delivered = 0
        last_err = None
        for phone in admin_phones:
            try:
                req = Request(
                    f"https://graph.facebook.com/v21.0/{quote(phone_id)}/messages",
                    data=json.dumps(
                        {
                            "messaging_product": "whatsapp",
                            "to": phone,
                            "type": "text",
                            "text": {"body": wa_msg},
                        }
                    ).encode("utf-8"),
                    method="POST",
                    headers={
                        "Content-Type": "application/json",
                        "Authorization": f"Bearer {ctoken}",
                    },
                )
                with urlopen(req, timeout=8):
                    pass
                delivered += 1
            except Exception as exc:
                last_err = str(exc)
        results["whatsapp"] = {
            "sent": delivered > 0,
            "provider": "cloud",
            "deliveredCount": delivered,
            "totalTargets": len(admin_phones),
            **({"error": last_err} if last_err else {}),
        }
    else:
        results["whatsapp"] = {"sent": False, "skipped": True, "provider": provider or "none"}

    if results["telegram"].get("error"):
        print(f"[notify] Erro Telegram: {results['telegram']['error']}")
    elif results["telegram"].get("skipped"):
        print("[notify] Telegram ignorado: configure TELEGRAM_BOT_TOKEN e TELEGRAM_ADMIN_CHAT_ID no .env.local")
    elif results["telegram"].get("sent"):
        print("[notify] Telegram enviado para os administradores.")

    if results["whatsapp"].get("error"):
        print(f"[notify] Erro WhatsApp: {results['whatsapp']['error']}")
    elif results["whatsapp"].get("skipped"):
        print("[notify] WhatsApp ignorado: configure WHATSAPP_PROVIDER e a chave do provedor (ex.: CallMeBot) no .env.local")
    elif results["whatsapp"].get("sent"):
        print(f"[notify] WhatsApp ({results['whatsapp'].get('provider')}) enviado para {results['whatsapp'].get('deliveredCount')} administrador(es).")

    return results


def process_telegram_update(update: dict):
    if "callback_query" in update:
        cq = update["callback_query"]
        chat_id = str(cq.get("message", {}).get("chat", {}).get("id") or cq.get("from", {}).get("id") or "")
        msg_id = cq.get("message", {}).get("message_id")
        data = str(cq.get("data") or "").strip()
        authorized, actor_name = resolve_actor_admin(cq.get("from"), chat_id)

        if not authorized:
            telegram_api(
                "answerCallbackQuery",
                {
                    "callback_query_id": cq["id"],
                    "text": "Acesso restrito aos administradores (@tiag0w e @marcohygino).",
                    "show_alert": True,
                },
            )
            return

        if data == "listar_pendentes":
            pending = api_list_pending()
            telegram_api("answerCallbackQuery", {"callback_query_id": cq["id"], "text": f"{len(pending)} pendente(s)."})
            if not pending:
                telegram_api("sendMessage", {"chat_id": chat_id, "text": "✅ Nenhuma reserva pendente no momento."})
                return
            kb = [
                [{"text": f"{r['nome']} • {r['numerosTexto'][:22]} ({r['idReserva'][-4:]})", "callback_data": f"ver:{r['idReserva']}"}]
                for r in pending[:15]
            ]
            kb.append([{"text": "🔄 Atualizar lista", "callback_data": "listar_pendentes"}])
            telegram_api(
                "sendMessage",
                {
                    "chat_id": chat_id,
                    "text": f"📋 <b>Reservas pendentes ({len(pending)})</b>\nSelecione uma para confirmar:",
                    "parse_mode": "HTML",
                    "reply_markup": {"inline_keyboard": kb},
                },
            )
            return

        if data.startswith("ver:"):
            rid = data[4:].strip().upper()
            found = next((r for r in api_list_pending() if r["idReserva"].upper() == rid), None)
            if not found:
                telegram_api("answerCallbackQuery", {"callback_query_id": cq["id"], "text": "Reserva não está mais pendente.", "show_alert": True})
                return
            telegram_api("answerCallbackQuery", {"callback_query_id": cq["id"]})
            txt = (
                f"🧾 <b>Detalhes da reserva</b>\n\n"
                f"<b>ID:</b> <code>{html.escape(found['idReserva'])}</code>\n"
                f"<b>Nome:</b> {html.escape(found['nome'])}\n"
                f"<b>Números:</b> <code>{html.escape(found['numerosTexto'])}</code>\n"
                f"<b>Valor:</b> {html.escape(format_brl(found['valorTotal']))}"
            )
            kb = {
                "inline_keyboard": [
                    [
                        {"text": "✅ Marcar como PAGO", "callback_data": f"pago:{found['idReserva']}"},
                        {"text": "❌ Cancelar", "callback_data": f"cancelar:{found['idReserva']}"},
                    ],
                    [{"text": "📋 Ver reservas pendentes", "callback_data": "listar_pendentes"}],
                ]
            }
            telegram_api("editMessageText", {"chat_id": chat_id, "message_id": msg_id, "text": txt, "parse_mode": "HTML", "reply_markup": kb})
            return

        if data.startswith("pago:") or data.startswith("cancelar:"):
            is_paid = data.startswith("pago:")
            rid = data.split(":", 1)[1].strip()
            nxt = "pago" if is_paid else "cancelado"
            res = api_update_status(rid, nxt)
            r = res["reservation"]
            telegram_api("answerCallbackQuery", {"callback_query_id": cq["id"], "text": f"Reserva {rid} marcada como {nxt.upper()}!"})
            badge = "✅ PAGAMENTO CONFIRMADO (PAGO)" if is_paid else "❌ RESERVA CANCELADA"
            action_label = "Aprovado por" if is_paid else "Cancelado por"
            txt = (
                f"<b>{badge}</b>\n\n"
                f"<b>ID:</b> <code>{html.escape(r['idReserva'])}</code>\n"
                f"<b>Nome:</b> {html.escape(r['nome'])}\n"
                f"<b>Números:</b> <code>{html.escape(r['numerosTexto'])}</code>\n"
                f"<b>{action_label}:</b> {html.escape(actor_name)}\n\n"
                f"📊 Planilha atualizada para <b>{nxt}</b>."
            )
            telegram_api(
                "editMessageText",
                {
                    "chat_id": chat_id,
                    "message_id": msg_id,
                    "text": txt,
                    "parse_mode": "HTML",
                    "reply_markup": {"inline_keyboard": [[{"text": "📋 Ver reservas pendentes", "callback_data": "listar_pendentes"}]]},
                },
            )
            return

    msg = update.get("message")
    if not msg or not msg.get("text"):
        return
    chat_id = str(msg.get("chat", {}).get("id") or "")
    authorized, actor_name = resolve_actor_admin(msg.get("from"), chat_id)
    if not authorized:
        telegram_api(
            "sendMessage",
            {"chat_id": chat_id, "text": f"⛔ Acesso restrito (@tiag0w e @marcohygino). Seu Chat ID: {chat_id}"},
        )
        return

    cmd = msg["text"].strip().split()[0].lower().split("@")[0]
    if cmd in ("/start", "/ajuda", "/menu", "/pendentes", "/reservas"):
        pending = api_list_pending()
        kb = [
            [{"text": f"{r['nome']} • {r['numerosTexto'][:22]} ({r['idReserva'][-4:]})", "callback_data": f"ver:{r['idReserva']}"}]
            for r in pending[:15]
        ]
        kb.append([{"text": "🔄 Atualizar lista", "callback_data": "listar_pendentes"}])
        header = f"👋 Olá, <b>{html.escape(actor_name)}</b>!\nSeu Chat ID: <code>{html.escape(chat_id)}</code>\n\n"
        txt = header + (
            f"📋 <b>Reservas pendentes ({len(pending)})</b>\nSelecione uma reserva para confirmar como <b>PAGO</b>:"
            if pending
            else "✅ <b>Nenhuma reserva pendente no momento.</b>"
        )
        telegram_api("sendMessage", {"chat_id": chat_id, "text": txt, "parse_mode": "HTML", "reply_markup": {"inline_keyboard": kb}})


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC_DIR), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        super().end_headers()

    def send_json(self, code: int, payload: dict):
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/health":
            self.send_json(
                200,
                {
                    "ok": True,
                    "checks": {"modoMock": use_mock_mode()},
                    "notifications": {
                        "telegramAtivo": bool(
                            os.environ.get("TELEGRAM_BOT_TOKEN") and get_admin_chat_ids()
                        ),
                        "whatsappAutoProvider": os.environ.get("WHATSAPP_PROVIDER", "none"),
                    },
                    "message": "Servidor local Python ativo.",
                },
            )
            return

        if parsed.path == "/api/numeros":
            try:
                self.send_json(200, api_get_numbers())
            except Exception as exc:
                self.send_json(502, {"ok": False, "error": str(exc)})
            return

        if parsed.path == "/api/reservas":
            qs = parse_qs(parsed.query)
            rid = (qs.get("id") or [""])[0]
            if not rid:
                self.send_json(400, {"ok": False, "error": "Informe ?id=..."})
                return
            try:
                self.send_json(200, api_get_reservation_status(rid))
            except LookupError as exc:
                self.send_json(404, {"ok": False, "error": str(exc)})
            except Exception as exc:
                self.send_json(502, {"ok": False, "error": str(exc)})
            return

        super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        length = int(self.headers.get("Content-Length", "0") or 0)
        raw = self.rfile.read(length).decode("utf-8") if length > 0 else "{}"
        try:
            body = json.loads(raw)
        except Exception:
            self.send_json(400, {"ok": False, "error": "JSON inválido."})
            return

        if parsed.path == "/api/telegram":
            process_telegram_update(body)
            self.send_json(200, {"ok": True})
            return

        if parsed.path == "/api/reservas":
            nome = re.sub(r"\s+", " ", str(body.get("nome") or "").strip())
            contato = re.sub(r"\D", "", str(body.get("contato") or ""))
            nums = sorted({int(n) for n in (body.get("numeros") or []) if MIN_NUMBER <= int(n) <= MAX_NUMBER})

            if len(nome.split(" ")) < 2 or not re.match(r"^[1-9]\d{9,10}$", contato) or not nums:
                self.send_json(400, {"ok": False, "code": "VALIDATION_ERROR", "error": "Dados inválidos."})
                return

            if use_mock_mode():
                with MOCK_LOCK:
                    now = datetime.now(BRT)
                    reserved, paid = derive_mock_snapshot(now)
                    occupied = set(reserved) | set(paid)
                    conflicts = [n for n in nums if n in occupied]
                    if conflicts:
                        self.send_json(
                            409,
                            {
                                "ok": False,
                                "code": "NUMBERS_UNAVAILABLE",
                                "conflicts": conflicts,
                                "reserved": reserved,
                                "paid": paid,
                                "error": f"Números indisponíveis: {format_num_list(conflicts)}.",
                            },
                        )
                        return

                    suffix = "".join(random.choices("ABCDEFGHJKLMNPQRSTUVWXYZ23456789", k=4))
                    rid = f"BR-{now.strftime('%Y%m%d-%H%M')}-{suffix}"
                    row = {
                        "id_reserva": rid,
                        "created_at": now,
                        "data_hora_texto": now.strftime("%d/%m/%Y %H:%M"),
                        "nome": nome,
                        "contato": contato,
                        "numeros": nums,
                        "numeros_texto": format_num_list(nums),
                        "quantidade": len(nums),
                        "valor_total": len(nums) * PRICE_PER_NUMBER,
                        "status": "reservado",
                        "data_pagamento": "",
                    }
                    MOCK_ROWS.append(row)
                    reserved, paid = derive_mock_snapshot(now)
                    reservation = {
                        "idReserva": rid,
                        "dataHoraIso": now.isoformat(),
                        "dataHoraTexto": row["data_hora_texto"],
                        "expiresAtIso": (now + timedelta(hours=EXPIRATION_HOURS)).isoformat(),
                        "nome": nome,
                        "contato": contato,
                        "numeros": nums,
                        "numerosTexto": row["numeros_texto"],
                        "quantidade": row["quantidade"],
                        "valorTotal": row["valor_total"],
                        "status": "reservado",
                    }
            else:
                res = call_apps_script(
                    {
                        "action": "createReservation",
                        "nome": nome,
                        "contato": contato,
                        "numeros": nums,
                        "minNumber": MIN_NUMBER,
                        "maxNumber": MAX_NUMBER,
                        "expirationHours": EXPIRATION_HOURS,
                        "pricePerNumber": PRICE_PER_NUMBER,
                    }
                )
                if not res.get("ok"):
                    code = 409 if res.get("code") == "NUMBERS_UNAVAILABLE" else 400
                    self.send_json(code, res)
                    return
                reservation = res["reservation"]
                reserved = res.get("reserved", [])
                paid = res.get("paid", [])

            threading.Thread(
                target=notify_admin, args=(reservation,), daemon=True
            ).start()
            self.send_json(
                201,
                {
                    "ok": True,
                    "reservation": reservation,
                    "reserved": reserved,
                    "paid": paid,
                },
            )
            return

        self.send_json(404, {"ok": False, "error": "Rota não encontrada."})


def telegram_polling_loop():
    token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    if os.environ.get("TELEGRAM_LOCAL_POLLING") != "true" or not token:
        return
    try:
        telegram_api("deleteWebhook", {"drop_pending_updates": False})
    except Exception:
        pass
    print("[telegram-polling] Bot Telegram escutando comandos localmente...")
    offset = 0
    while True:
        try:
            url = f"https://api.telegram.org/bot{token}/getUpdates?offset={offset}&timeout=20"
            with urlopen(Request(url), timeout=25) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            if data.get("ok"):
                for upd in data.get("result", []):
                    offset = upd["update_id"] + 1
                    process_telegram_update(upd)
        except Exception:
            time.sleep(3)


if __name__ == "__main__":
    load_env_files()
    port = int(os.environ.get("PORT", "3000"))
    threading.Thread(target=telegram_polling_loop, daemon=True).start()
    mode_label = "MOCK LOCAL (memória)" if use_mock_mode() else "GOOGLE SHEETS (Apps Script)"
    print(f"\nBrick Rifa 2 (Python Dev Server) rodando em http://localhost:{port}")
    print(f"Modo de dados: {mode_label}\n")
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
