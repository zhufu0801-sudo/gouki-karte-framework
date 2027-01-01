# Gouki Karte (号機カルテ)

[简体中文](README.md) ｜ [日本語](README.ja.md) ｜ **English**

A "medical record" for every machine you have shipped: which parts are in it now, what was replaced and when, which parts an upgrade needs, which are missing, and the earliest date they can all be ready. The interface is in Japanese; the built-in guide is in Japanese and Chinese.

![Machine page (fictional data)](docs/screenshot.png)

## Try it in your browser first

**[Open the free trial](https://app.zhizhuai.top:8716/?lang=en)**: no sign-up, nothing to install. Companies and customers are fictional, everyone gets their own copy, and AI is limited to 5 uses a day per person. Please do not enter real company names or personal information.

The trial is a separate version with more features and content than this repository. See [this page](https://try.zhizhuai.top/products/en/karte.html) for an introduction and device requirements.

## Download and run (Windows)

1. Download **[gouki-karte-windows.zip](https://github.com/zhufu0801-sudo/gouki-karte-framework/releases/latest/download/gouki-karte-windows.zip)**, right-click it and choose "Extract All".
2. Open the extracted folder and double-click `start-demo.bat`. Nothing else to install.
3. Your browser opens by itself, already signed in. It contains five made-up machines, so click anything you like.

If Windows shows a blue warning the first time, click "More info", then "Run anyway". On a company PC that blocks it, ask your administrator. To stop, close the black window.

Older versions are under [Releases](https://github.com/zhufu0801-sudo/gouki-karte-framework/releases). The "Source code" files there are for developers.

**Mac, Linux, or running from source**: see "Run from source" below.

## What it is for

Machines of the same model drift apart as parts are replaced and upgraded. Working only from the parts list at shipment leads to wrong orders.

- **No wrong part numbers**: pick a machine and see what is in it now, when it changed, and how it differs from shipment.
- **Faster upgrade quotes**: choose the target spec and get the parts to replace, the shortages and the earliest ready date.
- **History and stock move together**: register a replacement once and both are updated.

**Who it suits**: companies that make or sell equipment and also handle service, upgrades and spare parts.

## Features

- Machines: current configuration, configuration on any date, replacement history, differences from shipment
- Upgrade calculation: parts to replace, parts already compliant, shortages, earliest ready date
- Projects, stock, purchase orders and receipts, three-level parts list
- Three roles, CSV import and export, automatic daily backup
- An API for other systems, for example [Shindan Navi](https://github.com/zhufu0801-sudo/shindan-navi-framework)

## Run from source

You need [Node.js](https://nodejs.org/) 22.16 or later and nothing else.

    git clone https://github.com/zhufu0801-sudo/gouki-karte-framework
    cd gouki-karte-framework
    node server.js --demo --open    # trial: fictional data, signed in as administrator
    node server.js --open           # real use: create the first administrator, start empty

The address is http://localhost:8701/ . To try other roles, sign out and use `staff` or `viewer` (password `demo-pass-2027`).

Data entry order, API and settings are described in the [Chinese README](README.md).

## What is not included

- This is a framework. It contains no real company, model, customer or stock data.
- Purchase orders are records only; nothing is sent to suppliers. No price or labour calculation.
- One part number and quantity per position; part serial numbers are not tracked.

## Problems?

Search the [Issues](https://github.com/zhufu0801-sudo/gouki-karte-framework/issues?q=is%3Aissue) first. If it is not there, open a new one and say what happened, how to reproduce it and what computer you use. Leave out customer names, phone numbers and keys.

## Questions and answers

### How is this different from a parts list (BOM)?

A BOM says what a model should contain when it ships. This records what each individual machine contains now and when parts were replaced.

### Does it order from suppliers automatically?

No. Orders are records, used to work out when all the parts will have arrived.

### Where is the data kept?

In an SQLite file on your own computer or server, backed up automatically every day. Unless you turn on AI reading of repair reports, no internet connection is needed.

### Is it free, and can I use it commercially?

Yes to both. The license is GPL-3.0: if you give a modified version to others, you must publish its source too.

## License

[GPL-3.0](LICENSE). You may use, modify and sell it. If you distribute a modified version, publish its source under GPL-3.0 too.

The fonts Noto Sans JP and Inter are under SIL OFL 1.1 (`public/*-LICENSE.txt`).
