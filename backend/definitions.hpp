#pragma once

#include <array>
#include <vector>

constexpr int ROWS = 9;
constexpr int COLS = 9;
constexpr int BOX_SIZE = 9;
constexpr int DOMAIN_SIZE = 9;

class state
{
  public:
    // empty cell is an implicit zero
    std::array<std::array<int, COLS>, ROWS> board{};

    constexpr bool is_valid() const
    {
        // mark seen numbers to check if board is valid
        std::array<int, ROWS> rows{};
        std::array<int, COLS> cols{};
        std::array<int, BOX_SIZE> box{};

        for (int r = 0; r < ROWS; ++r)
        {
            for (int c = 0; c < COLS; ++c)
            {
                int piece = board[r][c];

                if (piece == 0)
                    continue;
                if (piece < 1 or piece > 9)
                    return false;

                int bit = 1 << piece;
                int p_box = (r / 3) * 3 + c / 3;
                // if this number was seen before in the row, col or box invalid
                if (rows[r] & bit or cols[c] & bit or box[p_box] & bit)
                    return false;

                // record for future lookups
                rows[r] |= bit;
                cols[c] |= bit;
                box[p_box] |= bit;
            }
        }

        return true;
    }
};

struct cell
{
    int r, c;
    bool operator==(const cell &) const = default;
};

struct AC3_step
{
    std::array<std::array<int, COLS>, ROWS> board;
    std::array<std::array<std::vector<int>, COLS>, ROWS> domains;
    cell xi{-1, -1};
    cell xj{-1, -1};
    int removed_value = 0;
    bool assigned = false;
};

struct AC3_result
{
    bool consistent = true;
    bool fully_solved = false;
    std::vector<AC3_step> trace;
};
