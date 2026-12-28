import { SlashCommandBuilder, EmbedBuilder } from "discord.js";
import { getLevelLeaderboard, getRoleForLevel } from "../utils/levelingSystem.js";

const command = {
  data: new SlashCommandBuilder()
    .setName('leaderboard')
    .setDescription('Show the top 10 users by level'),
  
  async execute(interaction) {
    await interaction.deferReply();
    try {
      // Read the same in-memory XP data as /level, including changes not yet saved.
      const sortedUsers = await getLevelLeaderboard();

      const embed = new EmbedBuilder()
        .setColor('#ffd700')
        .setTitle('🏆 Server Leaderboard')
        .setDescription('Top 10 users by level and XP')
        .setTimestamp();
      
      // The top ten lookups can run together. Promise.all keeps ranking order.
      const lines = await Promise.all(sortedUsers.map(async ([userId, stats], i) => {
        const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}.`;
        const roleName = getRoleForLevel(stats.level);
        let username = 'Unknown User';
        try {
          username = (await interaction.client.users.fetch(userId)).username;
        } catch {
          // Keep the rank even if Discord cannot resolve a former member.
        }
        return `${medal} **${username}** - Level ${stats.level} (${stats.xp} XP) - *${roleName}*`;
      }));

      embed.setDescription(lines.join('\n') || 'No users found.');
      
      await interaction.editReply({ embeds: [embed] });
    } catch (error) {
      console.error('Error reading leaderboard:', error);
      await interaction.editReply('Error loading leaderboard data.');
    }
  },
};

export default command;
