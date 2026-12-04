import unittest

from import_backup import convert_backup


class BackupImportTests(unittest.TestCase):
    def test_preserves_text_duplicates_order_and_unread(self):
        backup = convert_backup(b"""<smses count="3">
          <sms address="TEST" contact_name="Example" body="A &amp; B&#10;next"
               date="1700000000001" type="1" read="0"/>
          <sms address="TEST" body="Earlier" date="1700000000000" type="2" read="1"/>
          <sms address="TEST" body="A &amp; B&#10;next"
               date="1700000000001" type="1" read="0"/>
        </smses>""")
        conversation = backup["conversations"][0]
        self.assertEqual(conversation["sender"], "Example")
        self.assertEqual(conversation["unreadCount"], 2)
        self.assertEqual([m["content"] for m in conversation["messages"]],
                         ["Earlier", "A & B\nnext", "A & B\nnext"])
        self.assertEqual(conversation["lastMessage"], "A & B\nnext")
        self.assertEqual(len({m["id"] for m in conversation["messages"]}), 3)

    def test_imports_mms_text_with_millisecond_timestamps(self):
        backup = convert_backup(b"""<smses count="1">
          <mms address="TEST" date="1700000000123" msg_box="2" read="1">
            <parts><part ct="application/smil" seq="-1" text="layout"/>
              <part ct="text/plain" seq="1" text="Second"/>
              <part ct="text/plain" seq="0" text="First"/></parts>
            <addrs><addr type="137" address="SELF"/><addr type="151" address="TEST"/></addrs>
          </mms>
        </smses>""")
        message = backup["conversations"][0]["messages"][0]
        self.assertEqual(message["content"], "First\nSecond")
        self.assertEqual(message["datetime"], "2023-11-14T22:13:20.123Z")
        self.assertEqual(message["sender"], "SELF")
        self.assertEqual(message["direction"], "outgoing")
        self.assertFalse(message["simulated"])

    def test_rejects_incomplete_or_unsupported_backup(self):
        for xml in (
            b'<smses count="2"/>',
            b'<smses count="1"><sms address="TEST" body="x" date="0" type="5" read="1"/></smses>',
            b"""<smses count="1"><mms address="TEST" date="0" msg_box="1" read="1">
              <parts><part ct="image/jpeg"/></parts></mms></smses>""",
        ):
            with self.subTest(xml=xml), self.assertRaises(ValueError):
                convert_backup(xml)

    def test_additional_messages_keep_xml_source_and_explicit_timezone(self):
        xml = b'<smses count="1"><sms address="TEST" body="Original" date="0" type="1" read="1"/></smses>'
        extra = {
            "id": "manual-test",
            "sender": "TEST",
            "content": "User addition",
            "datetime": "2026-12-02T16:04:00+01:00",
            "direction": "incoming",
            "simulated": True,
            "read": False,
        }
        backup = convert_backup(xml, [extra])
        self.assertEqual(backup["source"]["sha256"], convert_backup(xml)["source"]["sha256"])
        self.assertEqual(backup["source"]["messageCount"], 2)
        self.assertEqual(backup["source"]["xmlMessageCount"], 1)
        self.assertEqual(backup["source"]["additionalMessageCount"], 1)
        self.assertEqual(backup["conversations"][0]["unreadCount"], 1)
        self.assertEqual(backup["conversations"][0]["messages"][-1]["datetime"],
                         "2026-12-02T15:04:00.000Z")
        self.assertEqual(backup["conversations"][0]["messages"][-1]["transport"], "manual")
        self.assertEqual(extra["datetime"], "2026-12-02T16:04:00+01:00")
        self.assertEqual(len(convert_backup(xml, [{**extra, "sender": "OTHER"}])["conversations"]), 2)
        for additions in ([extra, extra], [{**extra, "datetime": "2026-12-02T16:04:00"}]):
            with self.assertRaises(ValueError):
                convert_backup(xml, additions)

    def test_supplemental_backup_merges_by_address_without_id_collisions(self):
        primary = b'<smses count="1"><sms address="TEST" body="Primary" date="2000" type="1" read="0"/></smses>'
        supplemental = b"""<smses count="3">
          <sms address="TEST" body="Earlier" date="1000" type="1" read="1"/>
          <sms address="TEST" body="Earlier" date="1001" type="1" read="1"/>
          <sms address="OTHER" body="Another thread" date="3000" type="1" read="0"/>
        </smses>"""
        backup = convert_backup(primary, supplemental_xml=supplemental)
        self.assertEqual(backup, convert_backup(primary, supplemental_xml=supplemental))
        self.assertEqual(backup["source"]["messageCount"], 4)
        self.assertEqual(backup["source"]["xmlMessageCount"], 4)
        self.assertEqual(backup["source"]["recordTypes"], {"sms": 4})
        self.assertEqual(backup["source"]["sha256"], convert_backup(primary)["source"]["sha256"])
        messages = [m for c in backup["conversations"] for m in c["messages"]]
        self.assertEqual(len({m["id"] for m in messages}), 4)
        conversation = next(c for c in backup["conversations"] if c["address"] == "TEST")
        self.assertEqual([m["content"] for m in conversation["messages"]],
                         ["Earlier", "Earlier", "Primary"])
        self.assertEqual(conversation["unreadCount"], 1)
        self.assertEqual(conversation["messages"][-1]["id"], "xml-sms-000000")
        self.assertTrue(all(not m["simulated"] for m in messages))
        with self.assertRaises(ValueError):
            convert_backup(primary, supplemental_xml=primary)


if __name__ == "__main__":
    unittest.main()
