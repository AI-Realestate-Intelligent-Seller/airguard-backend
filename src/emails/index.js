/**
 * Email templates. Each is (data) => { subject, html, text }.
 * Send them with services/email.service.js: emailService.send('ticketReply', to, data).
 */
module.exports = {
  accountCreated: require('./templates/accountCreated'),
  passwordReset: require('./templates/passwordReset'),
  passwordChanged: require('./templates/passwordChanged'),
  assignedToYou: require('./templates/assignedToYou'),
  demoRequestReceived: require('./templates/demoRequestReceived'),
  demoScheduled: require('./templates/demoScheduled'),
  demoCancelled: require('./templates/demoCancelled'),
  ticketReceived: require('./templates/ticketReceived'),
  ticketReply: require('./templates/ticketReply'),
  newsletterWelcome: require('./templates/newsletterWelcome'),
  verificationCode: require('./templates/verificationCode'),
  inquiryReceived: require('./templates/inquiryReceived'),
  inquiryReply: require('./templates/inquiryReply'),
  orderConfirmed: require('./templates/orderConfirmed'),
  orderShipped: require('./templates/orderShipped'),
  orderCancelled: require('./templates/orderCancelled'),
  dealProposal: require('./templates/dealProposal'),
};
