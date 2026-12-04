#!/usr/bin/env python3
"""Convert an SMS Backup & Restore XML export into the app's local data files."""

import argparse
from collections import Counter
from datetime import datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import xml.etree.ElementTree as ET


def new_conversation(address, timestamp):
    return {
        "id": "conversation-" + hashlib.sha256(address.encode("utf-8")).hexdigest()[:20],
        "sender": address,
        "address": address,
        "avatarType": "default",
        "avatarColor": "#625e79",
        "avatarInitial": "",
        "lastMessage": "",
        "timestamp": timestamp,
        "unreadCount": 0,
        "messages": [],
    }


def convert_backup(xml_bytes, additions=(), supplemental_xml=None):
    root = ET.fromstring(xml_bytes)
    if root.tag != "smses":
        raise ValueError("Expected an SMS Backup & Restore smses document.")
    if int(root.get("count", "-1")) != len(root):
        raise ValueError("The declared record count does not match the XML.")

    conversations = {}
    types = Counter()
    epoch = datetime(1970, 1, 1, tzinfo=timezone.utc)
    for index, record in enumerate(root):
        if record.tag not in ("sms", "mms"):
            raise ValueError(f"Unsupported record type at record {index + 1}.")
        kind = record.get("type" if record.tag == "sms" else "msg_box")
        if kind not in ("1", "2"):
            raise ValueError(f"Unsupported message direction at record {index + 1}.")
        incoming = kind == "1"
        address = record.get("address", "")
        if address.strip() in ("", "null", "insert-address-token"):
            raise ValueError(f"Missing conversation address at record {index + 1}.")
        if record.get("read") not in ("0", "1"):
            raise ValueError(f"Invalid read status at record {index + 1}.")

        self_address = record.get("self_phone_number")
        if self_address in (None, "", "null", "insert-address-token"):
            self_address = "You"
        if record.tag == "sms":
            content = record.get("body", "")
        else:
            parts = record.findall("./parts/part")
            if any(part.get("ct") not in ("text/plain", "application/smil") for part in parts):
                raise ValueError(f"Unsupported MMS attachment at record {index + 1}.")
            content = "\n".join(
                part.get("text", "") for part in sorted(parts, key=lambda part: int(part.get("seq", "0")))
                if part.get("ct") == "text/plain" and part.get("text") not in (None, "null")
            )
            peers = [
                addr.get("address") for addr in record.findall("./addrs/addr")
                if addr.get("type") == ("137" if incoming else "151")
            ]
            if peers != [address]:
                raise ValueError(f"Unsupported MMS participant layout at record {index + 1}.")
            if not incoming:
                senders = [
                    addr.get("address") for addr in record.findall("./addrs/addr")
                    if addr.get("type") == "137"
                    and addr.get("address") not in (None, "", "null", "insert-address-token")
                ]
                if len(senders) == 1:
                    self_address = senders[0]
        if not content.strip():
            raise ValueError(f"Empty message text at record {index + 1}.")
        datetime_iso = (epoch + timedelta(milliseconds=int(record.attrib["date"]))).isoformat(
            timespec="milliseconds"
        ).replace("+00:00", "Z")
        types[record.tag] += 1
        message = {
            "id": f"xml-{record.tag}-{index:06d}",
            "sender": address if incoming else self_address,
            "content": content,
            "datetime": datetime_iso,
            "direction": "incoming" if incoming else "outgoing",
            "simulated": False,
            "read": record.get("read") == "1",
            "transport": record.tag,
        }
        name = record.get("contact_name")
        if address not in conversations:
            conversations[address] = new_conversation(address, datetime_iso)
        conversation = conversations[address]
        if name not in (None, "", "null", "(Unknown)"):
            conversation["sender"] = name
        conversation["messages"].append(message)
        if incoming and not message["read"]:
            conversation["unreadCount"] += 1

    supplemental_source = None
    supplemental_count = 0
    if supplemental_xml is not None:
        if hashlib.sha256(supplemental_xml).digest() == hashlib.sha256(xml_bytes).digest():
            raise ValueError("The supplemental backup must differ from the primary backup.")
        supplemental = convert_backup(supplemental_xml)
        supplemental_source = supplemental["source"]
        supplemental_count = supplemental_source["messageCount"]
        types.update(supplemental_source["recordTypes"])
        for imported in supplemental["conversations"]:
            address = imported["address"]
            if address not in conversations:
                conversations[address] = new_conversation(address, imported["timestamp"])
            conversation = conversations[address]
            if conversation["sender"] == address:
                conversation["sender"] = imported["sender"]
            conversation["messages"].extend({
                **message,
                "id": f"supplemental-{supplemental_source['sha256'][:16]}-{message['id']}"
            } for message in imported["messages"])
            conversation["unreadCount"] += imported["unreadCount"]

    message_ids = {message["id"] for conversation in conversations.values()
                   for message in conversation["messages"]}
    if not isinstance(additions, (list, tuple)):
        raise ValueError("Additional messages must be a JSON array.")
    for index, message in enumerate(additions):
        if (not isinstance(message, dict)
                or any(not isinstance(message.get(key), str) or not message[key].strip()
                       for key in ("id", "sender", "content", "datetime"))
                or message["id"] in message_ids
                or message.get("direction") != "incoming"
                or message.get("simulated") is not True
                or not isinstance(message.get("read"), bool)):
            raise ValueError(f"Invalid additional message at position {index + 1}.")
        date = datetime.fromisoformat(message["datetime"].replace("Z", "+00:00"))
        if date.tzinfo is None:
            raise ValueError(f"Additional message {index + 1} needs an explicit time zone.")
        message = {
            **message,
            "datetime": date.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            "transport": "manual",
        }
        address = message["sender"]
        if address not in conversations:
            conversations[address] = new_conversation(address, message["datetime"])
        conversations[address]["messages"].append(message)
        if not message["read"]:
            conversations[address]["unreadCount"] += 1
        message_ids.add(message["id"])

    result = list(conversations.values())
    for conversation in result:
        conversation["messages"].sort(key=lambda message: message["datetime"])
        latest = conversation["messages"][-1]
        conversation["lastMessage"] = latest["content"]
        conversation["timestamp"] = latest["datetime"]
        if conversation["sender"] != conversation["address"]:
            conversation["avatarType"] = "initial"
            conversation["avatarInitial"] = conversation["sender"][0].upper()[:2]
    result.sort(key=lambda conversation: conversation["timestamp"], reverse=True)
    return {
        "source": {
            "sha256": hashlib.sha256(xml_bytes).hexdigest(),
            "messageCount": len(root) + supplemental_count + len(additions),
            "xmlMessageCount": len(root) + supplemental_count,
            "additionalMessageCount": len(additions),
            "conversationCount": len(result),
            "recordTypes": dict(types),
            "supplementalBackup": supplemental_source,
        },
        "conversations": result,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("xml", type=Path, help="Read-only source XML backup")
    args = parser.parse_args()
    directory = Path(__file__).resolve().parent
    try:
        additions_path = directory / "additional-messages.json"
        additions = json.loads(additions_path.read_text(encoding="utf-8")) if additions_path.exists() else []
        supplemental_path = directory / "supplemental-backup.xml"
        supplemental_xml = supplemental_path.read_bytes() if supplemental_path.exists() else None
        backup = convert_backup(args.xml.read_bytes(), additions, supplemental_xml)
    except (OSError, ET.ParseError, ValueError, KeyError, OverflowError) as error:
        parser.exit(1, f"Import failed; no app data was written: {error}\n")
    for filename, data in (
        ("messages.json", backup),
        ("conversations.json", backup["conversations"]),
    ):
        (directory / filename).write_text(
            json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
    source = backup["source"]
    print(f"Imported {source['messageCount']} messages across {source['conversationCount']} conversations.")
    print("Both JSON files were regenerated. Bump the service worker cache before previewing.")


if __name__ == "__main__":
    main()
