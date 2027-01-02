import Foundation

// New native labels use the same five translated languages as the board controls.
extension GameStore {
    func friendText(_ label: String, name: String = "") -> String {
        guard let index = ["de", "es", "fr", "it", "pt"].firstIndex(of: language),
              let line = Self.friendLabels[label] else { return t(label, ["name": name]) }
        return line[index].replacingOccurrences(of: "{name}", with: name)
    }

    private static let friendLabels: [String: [String]] = [
        "Friends": ["Freunde", "Amigos", "Amis", "Amici", "Amigos"],
        "Invite friends": ["Freunde einladen", "Invitar a amigos", "Inviter des amis", "Invita amici", "Convidar amigos"],
        "Invite": ["Einladen", "Invitar", "Inviter", "Invita", "Convidar"],
        "Invitation sent": ["Einladung gesendet", "Invitación enviada", "Invitation envoyée", "Invito inviato", "Convite enviado"],
        "Invitations": ["Einladungen", "Invitaciones", "Invitations", "Inviti", "Convites"],
        "Join": ["Beitreten", "Unirse", "Rejoindre", "Entra", "Entrar"],
        "Dismiss": ["Ablehnen", "Descartar", "Ignorer", "Ignora", "Dispensar"],
        "Invitation expired.": ["Einladung abgelaufen.", "La invitación caducó.", "Invitation expirée.", "Invito scaduto.", "O convite expirou."],
        "Invitations expire in 15 minutes.": [
            "Einladungen verfallen nach 15 Minuten.", "Las invitaciones caducan a los 15 minutos.",
            "Les invitations expirent au bout de 15 minutes.", "Gli inviti scadono dopo 15 minuti.", "Os convites expiram em 15 minutos."
        ],
        "Leave your current game or room before joining another.": [
            "Verlasse zuerst deine aktuelle Partie oder deinen Raum.", "Sal de tu partida o sala antes de entrar en otra.",
            "Quittez la partie ou le salon en cours avant d’en rejoindre un autre.",
            "Esci dalla partita o dalla stanza attuale prima di entrare in un’altra.", "Saia da partida ou sala atual antes de entrar em outra."
        ],
        "Search": ["Suchen", "Buscar", "Rechercher", "Cerca", "Buscar"],
        "Refresh": ["Aktualisieren", "Actualizar", "Actualiser", "Aggiorna", "Atualizar"],
        "Add friend": ["Freund hinzufügen", "Añadir amigo", "Ajouter un ami", "Aggiungi amico", "Adicionar amigo"],
        "Exact username": ["Genauer Benutzername", "Usuario exacto", "Nom d’utilisateur exact", "Nome utente esatto", "Nome de usuário exato"],
        "Friend requests": ["Freundschaftsanfragen", "Solicitudes de amistad", "Demandes d’amitié", "Richieste di amicizia", "Pedidos de amizade"],
        "Sent requests": ["Gesendete Anfragen", "Solicitudes enviadas", "Demandes envoyées", "Richieste inviate", "Pedidos enviados"],
        "Send request": ["Anfrage senden", "Enviar solicitud", "Envoyer la demande", "Invia richiesta", "Enviar pedido"],
        "Request sent": ["Anfrage gesendet", "Solicitud enviada", "Demande envoyée", "Richiesta inviata", "Pedido enviado"],
        "Cancel request": ["Anfrage zurückziehen", "Cancelar solicitud", "Annuler la demande", "Annulla richiesta", "Cancelar pedido"],
        "No friends yet.": ["Noch keine Freunde.", "Aún no tienes amigos.", "Aucun ami pour le moment.", "Ancora nessun amico.", "Nenhum amigo ainda."],
        "Send a friend request to {name}?": [
            "Freundschaftsanfrage an {name} senden?", "¿Enviar una solicitud de amistad a {name}?", "Envoyer une demande d’amitié à {name} ?",
            "Inviare una richiesta di amicizia a {name}?", "Enviar um pedido de amizade a {name}?"
        ],
        "Remove friend": ["Freund entfernen", "Eliminar amigo", "Retirer de mes amis", "Rimuovi amico", "Remover amigo"],
        "Remove {name} from your friends?": [
            "{name} aus deiner Freundesliste entfernen?", "¿Eliminar a {name} de tus amigos?", "Retirer {name} de vos amis ?",
            "Rimuovere {name} dagli amici?", "Remover {name} da sua lista de amigos?"
        ],
        "Block": ["Blockieren", "Bloquear", "Bloquer", "Blocca", "Bloquear"],
        "Unblock": ["Freigeben", "Desbloquear", "Débloquer", "Sblocca", "Desbloquear"],
        "Blocked players": ["Blockierte Spieler", "Jugadores bloqueados", "Joueurs bloqués", "Giocatori bloccati", "Jogadores bloqueados"],
        "Block {name}?": ["{name} blockieren?", "¿Bloquear a {name}?", "Bloquer {name} ?", "Bloccare {name}?", "Bloquear {name}?"],
        "Enter an exact username.": [
            "Gib den genauen Benutzernamen ein.", "Escribe el nombre de usuario exacto.", "Saisissez le nom d’utilisateur exact.",
            "Inserisci il nome utente esatto.", "Digite o nome de usuário exato."
        ],
        "That username is unavailable.": [
            "Dieser Benutzername ist nicht verfügbar.", "Ese usuario no está disponible.", "Ce nom d’utilisateur est indisponible.",
            "Questo nome utente non è disponibile.", "Esse nome de usuário não está disponível."
        ],
        "Too many friends or requests.": [
            "Zu viele Freunde oder Anfragen.", "Demasiados amigos o solicitudes.", "Trop d’amis ou de demandes.",
            "Troppi amici o richieste.", "Muitos amigos ou pedidos."
        ],
        "Your friends list changed. Refresh and try again.": [
            "Deine Freundesliste hat sich geändert. Aktualisiere sie und versuche es erneut.",
            "Tu lista de amigos ha cambiado. Actualízala y vuelve a intentarlo.",
            "Votre liste d’amis a changé. Actualisez-la et réessayez.", "La lista degli amici è cambiata. Aggiorna e riprova.",
            "Sua lista de amigos mudou. Atualize e tente de novo."
        ],
        "Friends are unavailable. Try again later.": [
            "Freundesliste nicht verfügbar. Versuche es später erneut.", "La lista de amigos no está disponible. Inténtalo más tarde.",
            "Liste d’amis indisponible. Réessayez plus tard.", "Lista degli amici non disponibile. Riprova più tardi.",
            "Lista de amigos indisponível. Tente novamente mais tarde."
        ]
    ]
}
