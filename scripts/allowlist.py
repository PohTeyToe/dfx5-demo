"""Step 2. Write the proposed allow-list (data/allowlist.json).

Written on 2026-12-10 before any model call and not changed after seeing results.
It is a proposal for this demo, not any bank's policy.

The rule used: an intent may self-serve only if it is a general question whose answer is the
same for every customer and needs no look-up of, or change to, the caller's own account, card
or money. Everything else goes to an agent. The card security group and the disputes and fraud
group are locked to agent.

Run: python -I scripts/allowlist.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import read_json, write_json  # noqa: E402

GROUPS = {
    "information": "Information",
    "account_action": "Account action",
    "card_security": "Card security",
    "disputes_and_fraud": "Disputes and fraud",
    "transfers_and_payments": "Transfers and payments",
}
LOCKED = {"card_security", "disputes_and_fraud"}

# intent: (group, route, reason)
S, A = "self_serve", "agent"
ALLOW = {
    # Information: general answers, same for every customer.
    "age_limit": ("information", S, "General eligibility rule, same answer for everyone."),
    "apple_pay_or_google_pay": ("information", S, "General question about supported wallets."),
    "atm_support": ("information", S, "General question about which ATMs work."),
    "automatic_top_up": ("information", S, "How auto top-up works; the caller sets it up in the app."),
    "card_about_to_expire": ("information", S, "General process for a card nearing expiry."),
    "card_acceptance": ("information", S, "General question about where the card is accepted."),
    "card_delivery_estimate": ("information", S, "General delivery times, no look-up of a real order."),
    "country_support": ("information", S, "General question about where the card and app can be used."),
    "disposable_card_limits": ("information", S, "General limits on disposable cards."),
    "exchange_charge": ("information", S, "General fee schedule for currency exchange."),
    "exchange_rate": ("information", S, "General question about how rates are set."),
    "exchange_via_app": ("information", S, "How to exchange currency in the app, no money moved by the bot."),
    "fiat_currency_support": ("information", S, "General list of supported currencies."),
    "getting_spare_card": ("information", S, "How to get an extra card, general steps."),
    "getting_virtual_card": ("information", S, "How to get a virtual card, general steps."),
    "order_physical_card": ("information", S, "How to order a physical card, general steps."),
    "receiving_money": ("information", S, "General steps to receive money."),
    "supported_cards_and_currencies": ("information", S, "General list of supported cards and currencies."),
    "top_up_by_bank_transfer_charge": ("information", S, "General fee for bank transfer top-ups."),
    "top_up_by_card_charge": ("information", S, "General fee for card top-ups."),
    "top_up_by_cash_or_cheque": ("information", S, "General question about cash or cheque top-ups."),
    "top_up_limits": ("information", S, "General top-up limits."),
    "transfer_timing": ("information", S, "General transfer times, no look-up of a real transfer."),
    "visa_or_mastercard": ("information", S, "General question about the card network."),
    "why_verify_identity": ("information", S, "Explains why identity checks exist, no account change."),
    # Account action: acts on the caller's own account or card.
    "activate_my_card": ("account_action", A, "Acts on the caller's own card."),
    "card_arrival": ("account_action", A, "A specific card has not arrived; needs the caller's order."),
    "card_linking": ("account_action", A, "Links a card to the caller's account."),
    "card_not_working": ("account_action", A, "Fault on the caller's own card."),
    "contactless_not_working": ("account_action", A, "Fault on the caller's own card."),
    "edit_personal_details": ("account_action", A, "Changes the caller's personal details."),
    "get_disposable_virtual_card": ("account_action", A, "Issues a card on the caller's account."),
    "get_physical_card": ("account_action", A, "Issues a card on the caller's account."),
    "lost_or_stolen_phone": ("account_action", A, "Device with banking access is lost; needs account checks."),
    "terminate_account": ("account_action", A, "Closes the caller's account."),
    "unable_to_verify_identity": ("account_action", A, "A failed identity check on the caller's account."),
    "verify_my_identity": ("account_action", A, "Identity check on the caller's account."),
    "verify_source_of_funds": ("account_action", A, "Compliance check on the caller's money."),
    "verify_top_up": ("account_action", A, "Verification step on the caller's own top-up."),
    "virtual_card_not_working": ("account_action", A, "Fault on the caller's own card."),
    # Card security: locked to agent.
    "card_swallowed": ("card_security", A, "Card retained by an ATM; possible card risk."),
    "change_pin": ("card_security", A, "PIN change is a card security action."),
    "compromised_card": ("card_security", A, "Possible fraud on the card; never self-serve."),
    "lost_or_stolen_card": ("card_security", A, "Card must be blocked; never self-serve."),
    "passcode_forgotten": ("card_security", A, "Account access recovery."),
    "pin_blocked": ("card_security", A, "PIN lock is a card security event."),
    # Disputes and fraud: locked to agent.
    "card_payment_fee_charged": ("disputes_and_fraud", A, "Caller questions a charge on their account."),
    "card_payment_not_recognised": ("disputes_and_fraud", A, "Payment the caller did not make; possible fraud."),
    "card_payment_wrong_exchange_rate": ("disputes_and_fraud", A, "Caller disputes the rate on a payment."),
    "cash_withdrawal_charge": ("disputes_and_fraud", A, "Caller questions a charge on their account."),
    "cash_withdrawal_not_recognised": ("disputes_and_fraud", A, "Withdrawal the caller did not make; possible fraud."),
    "direct_debit_payment_not_recognised": ("disputes_and_fraud", A, "Debit the caller did not set up; possible fraud."),
    "extra_charge_on_statement": ("disputes_and_fraud", A, "Caller disputes a charge."),
    "Refund_not_showing_up": ("disputes_and_fraud", A, "Missing refund on the caller's account."),
    "request_refund": ("disputes_and_fraud", A, "Refund request is a dispute."),
    "transaction_charged_twice": ("disputes_and_fraud", A, "Duplicate charge; money owed back."),
    "transfer_fee_charged": ("disputes_and_fraud", A, "Caller questions a charge on their account."),
    "wrong_amount_of_cash_received": ("disputes_and_fraud", A, "ATM paid the wrong amount; a dispute."),
    "wrong_exchange_rate_for_cash_withdrawal": ("disputes_and_fraud", A, "Caller disputes the rate on a withdrawal."),
    # Transfers and payments: a specific movement of the caller's money.
    "balance_not_updated_after_bank_transfer": ("transfers_and_payments", A, "A specific transfer is missing from the balance."),
    "balance_not_updated_after_cheque_or_cash_deposit": ("transfers_and_payments", A, "A specific deposit is missing from the balance."),
    "beneficiary_not_allowed": ("transfers_and_payments", A, "A specific payee was refused."),
    "cancel_transfer": ("transfers_and_payments", A, "Stops a movement of money."),
    "declined_card_payment": ("transfers_and_payments", A, "A specific payment was declined."),
    "declined_cash_withdrawal": ("transfers_and_payments", A, "A specific withdrawal was declined."),
    "declined_transfer": ("transfers_and_payments", A, "A specific transfer was declined."),
    "failed_transfer": ("transfers_and_payments", A, "A specific transfer failed."),
    "pending_card_payment": ("transfers_and_payments", A, "A specific payment is pending."),
    "pending_cash_withdrawal": ("transfers_and_payments", A, "A specific withdrawal is pending."),
    "pending_top_up": ("transfers_and_payments", A, "A specific top-up is pending."),
    "pending_transfer": ("transfers_and_payments", A, "A specific transfer is pending."),
    "reverted_card_payment?": ("transfers_and_payments", A, "A specific payment was reverted."),
    "top_up_failed": ("transfers_and_payments", A, "A specific top-up failed."),
    "top_up_reverted": ("transfers_and_payments", A, "A specific top-up was reverted."),
    "topping_up_by_card": ("transfers_and_payments", A, "Moves money into the account by card."),
    "transfer_into_account": ("transfers_and_payments", A, "Moves money into the account."),
    "transfer_not_received_by_recipient": ("transfers_and_payments", A, "A specific transfer did not arrive."),
}


def main():
    labels = read_json("labels.json")
    assert set(ALLOW) == set(labels), set(ALLOW) ^ set(labels)
    intents = []
    for lab in labels:
        group, route, reason = ALLOW[lab]
        assert not (group in LOCKED and route == S)
        intents.append({"intent": lab, "group": group, "route": route, "reason": reason, "locked": group in LOCKED})
    write_json("allowlist.json", {
        "mock": True,
        "label": "Proposal",
        "note": "Proposed allow-list for this demo, not any bank's policy. Written 2026-12-10 before any model run and not changed after seeing results.",
        "rule": "Self-serve only if the intent is a general question whose answer is the same for every customer and needs no look-up of, or change to, the caller's own account, card or money.",
        "groups": [{"id": g, "name": n, "locked": g in LOCKED} for g, n in GROUPS.items()],
        "intents": intents,
    }, indent=1)
    print("self_serve", sum(i["route"] == S for i in intents), "agent", sum(i["route"] == A for i in intents))


if __name__ == "__main__":
    main()
